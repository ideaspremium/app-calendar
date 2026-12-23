import { ATTR_PARAM } from "./attribution-params";

/**
 * Atribución en el navegador (página pública de reserva), según la «Atribución común de
 * la suite» (CONVERSIONES 1.5 / LEADS 1.4).
 *
 * De dónde sale:
 *  1. Embebida: `pc_attr` en la URL, que pone embed.js con los datos de la web que embebe
 *     (su URL, su referrer, sus UTM o los de su cookie `ips_utm`, y `first_touch_at`). Esa
 *     cookie es del dominio del negocio (regla 5) y la atribución que trae sí vale.
 *  2. Enlace directo: solo los `utm_*` de la propia URL. calendars360.ai sirve a más de un
 *     negocio, así que aquí la cookie `ips_utm` NO se lee ni se escribe (regla 7, ficha
 *     CB-11) y `first_touch_at` va `null`. Si el navegador conserva la cookie de versiones
 *     anteriores, se borra sin leerla.
 * `captured_at` aquí es orientativo: el servidor lo fija al instante de la reserva.
 * Se guarda en sessionStorage para no perderla al navegar entre pantallas, en una clave
 * por negocio: lo capturado en la página de un negocio nunca pasa a la de otro. Una visita
 * con UTM sustituye a una sin UTM, nunca al revés.
 */
export type ClientAttribution = {
  page_url: string | null;
  referrer: string | null;
  utm: Record<"source" | "medium" | "campaign" | "content" | "term", string | null>;
  captured_at: string;
  first_touch_at: string | null;
};

const KEYS = ["source", "medium", "campaign", "content", "term"] as const;
/** Clave antigua, común a todos los negocios: ya no se lee; se borra si sigue ahí. */
const LEGACY_STORE = "pc_attribution";
const COOKIE = "ips_utm";

const hasUtm = (a: ClientAttribution | null) => !!a && KEYS.some((k) => a.utm?.[k]);
const clean = (v: unknown) => {
  const t = typeof v === "string" ? v.trim().slice(0, 200) : "";
  return t || null;
};

/** Instante con el desfase del navegador: 2026-09-28T10:05:00-04:00. */
export function isoWithOffset(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  let o = -d.getTimezoneOffset();
  const sign = o >= 0 ? "+" : "-";
  o = Math.abs(o);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(o / 60))}:${p(o % 60)}`;
}

/**
 * Clave de sessionStorage del negocio de esta página: el primer tramo de la ruta
 * (`/<negocio>/<servicio>`). Sin tramo reconocible no se guarda nada.
 */
function storeKey(): string | null {
  try {
    const slug = decodeURIComponent(window.location.pathname.split("/")[1] ?? "").trim().toLowerCase();
    return slug ? `pc_attribution:${slug}` : null;
  } catch {
    return null;
  }
}

/**
 * Regla 7: en este dominio la cookie `ips_utm` no se usa. Se borra, sin leerla, la que
 * hayan dejado versiones anteriores, igual que la clave de sesión común a todos los negocios.
 */
function dropSharedState() {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE}=; max-age=0; path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookies bloqueadas: no hay nada que borrar */
  }
  try {
    sessionStorage.removeItem(LEGACY_STORE);
  } catch {
    /* almacenamiento bloqueado */
  }
}

function fromBase64Url(v: string): unknown {
  const b64 = v.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Quita de una URL los parámetros internos (no son de la página del visitante). */
function publicUrl(href: string) {
  try {
    const u = new URL(href);
    for (const k of [ATTR_PARAM, "embed", "estilo", "lang"]) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return href;
  }
}

function fromEmbed(params: URLSearchParams): ClientAttribution | null {
  const raw = params.get(ATTR_PARAM);
  if (!raw) return null;
  try {
    const v = fromBase64Url(raw) as Partial<ClientAttribution> & { utm?: Record<string, unknown> };
    if (!v || typeof v !== "object") return null;
    const utm = Object.fromEntries(KEYS.map((k) => [k, clean(v.utm?.[k])])) as ClientAttribution["utm"];
    return {
      page_url: typeof v.page_url === "string" ? v.page_url : null,
      referrer: typeof v.referrer === "string" && v.referrer ? v.referrer : null,
      utm,
      captured_at: isoWithOffset(),
      first_touch_at: typeof v.first_touch_at === "string" ? v.first_touch_at : null,
    };
  } catch {
    return null;
  }
}

function fromDirectVisit(params: URLSearchParams): ClientAttribution {
  // Solo los UTM de la URL de esta visita; sin cookie no hay primer contacto (regla 7).
  const utm = Object.fromEntries(KEYS.map((k) => [k, clean(params.get(`utm_${k}`))])) as ClientAttribution["utm"];
  return {
    page_url: publicUrl(window.location.href),
    referrer: document.referrer || null,
    utm,
    captured_at: isoWithOffset(),
    first_touch_at: null,
  };
}

function readStored(): ClientAttribution | null {
  try {
    const key = storeKey();
    const v = key ? sessionStorage.getItem(key) : null;
    return v ? (JSON.parse(v) as ClientAttribution) : null;
  } catch {
    return null;
  }
}

/** Llamar al cargar la página de reserva. Devuelve la atribución vigente. */
export function captureAttribution(): ClientAttribution | null {
  try {
    dropSharedState();
    const params = new URLSearchParams(window.location.search);
    const fresh = fromEmbed(params) ?? fromDirectVisit(params);
    const stored = readStored();
    const chosen = stored && !hasUtm(fresh) && hasUtm(stored) ? stored : fresh;
    try {
      const key = storeKey();
      if (key) sessionStorage.setItem(key, JSON.stringify(chosen));
    } catch {
      /* navegación privada o almacenamiento bloqueado: se usa en memoria */
    }
    return chosen;
  } catch {
    return null;
  }
}

/** Tras reservar: la manda al servidor con el id de reserva de Nylas. Nunca falla. */
export function sendAttribution(bookingId: string, attribution: ClientAttribution | null) {
  const a = attribution ?? readStored();
  if (!a || !bookingId) return;
  try {
    void fetch("/api/public/attribution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: bookingId, attribution: { ...a, captured_at: isoWithOffset() } }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* sin atribución, la reserva sigue siendo válida */
  }
}
