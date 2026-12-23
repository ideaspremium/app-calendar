# Contrato · Conversiones → Xtrategy360

**Versión 1.5** · 23 de diciembre de 2026 · Ideas Premium Solutions
**Emisores:** Premium Calendar (reservas) · SaaS de landing pages (formularios) · Premium Chatbots (reservas creadas por bots, vía Calendar) · futuros (CRM, comercio).
**Consumidor:** Xtrategy360.

> Única fuente de verdad sobre cómo llegan las conversiones a Xtrategy360. Sustituye íntegramente a la versión 1.4. Debe estar, idéntico, en los proyectos de Premium Calendar, Premium Chatbots y Xtrategy360 y en sus repositorios (`/docs/`). Se apoya en `XTRATEGY360_Decisiones_Cerradas_v1` y `CONTRATO_BUSINESS_ID` v1.2.

> **Nombres (sept. 2026):** Premium Calendar pasa a llamarse **Calendars360** (`calendars360.ai`) y Premium Chatbots **Chatbots360** (`chatbots360.ai`). Los identificadores internos de este contrato no cambian.

---

## 1. Qué es una conversión

Un hecho medible que el negocio considera resultado: una reserva, un formulario enviado, una compra, una llamada. En Xtrategy360 toda conversión se guarda en `conversions` con `source`, `source_id` (únicos), `type`, `status`, `occurred_at`, `business_id`, y los enlaces de atribución (`lead_id`, `campaign_id`, `asset_id`, `utm`).

**Regla de identidad:** `(source, source_id)` es la clave. Volver a recibir el mismo par actualiza; nunca duplica.

## 2. Convención de atribución (común a todos los emisores)

Dos mecanismos, complementarios:

| Mecanismo | Cuándo | Qué se transporta |
|---|---|---|
| **UTM** | El visitante llega a una página (landing, web del negocio, página pública de Calendar) con parámetros `utm_*` | `utm_source, utm_medium, utm_campaign (= code de campaña), utm_content (= utm_content del activo), utm_term`, más `page_url` y `referrer` |
| **`external_ref`** | Un sistema (bot, landing, CRM) crea la conversión por API en nombre de un lead ya conocido | JSON con los identificadores de la suite |

Formato de `external_ref` (jsonb) que todo emisor debe respetar cuando cree una conversión por API:

```json
{
  "suite": "ips",
  "contract": "conversiones-1.0",
  "business_id": "uuid",
  "lead_id": "uuid del lead en Premium Chatbots, si lo hay",
  "campaign_id": "code de campaña de Xtrategy360, si se conoce",
  "asset_id": "utm_content del activo, si se conoce",
  "origin_app": "chatbots | landing | crm | xtrategy360"
}
```

Claves ausentes se omiten; no se envían vacías. `utm.campaign` y `external_ref.campaign_id` llevan el `code` en minúsculas tal cual (`feeling-lafocaccia-202610-001`). *(1.1)* Premium Calendar acepta `external_ref` como texto (compatibilidad) o como este objeto; el objeto se guarda en JSON canónico y `GET /bookings?external_ref=` lo acepta con las claves en cualquier orden.

## 3. Premium Calendar → Xtrategy360 (reservas)

### 3.1 Cambios en Premium Calendar

1. **`clients.business_id uuid`** (nullable en transición) — `CONTRATO_BUSINESS_ID` 1.1.
2. **`bookings.attribution jsonb`** — capturada por el widget/página pública en reservas `source = web` (mismo esquema que §5 de `CONTRATO_LEADS`: `page_url`, `referrer`, `utm`, `captured_at`). El script `embed.js` lee los `utm_*` de la página anfitriona (y de la cookie de primera parte, 30 días) y los pasa a la página de reserva; la página los persiste al crear la cita. En reservas `source = api`, `attribution` puede venir en el cuerpo de `POST /bookings` (opcional).
3. **Listado incremental** en la API v1: `GET /bookings?updated_since=<ISO 8601 con desfase>&limit=<1..200>&cursor=<opaco>`, ordenado por `updated_at, id`, que devuelve **todas** las citas de los calendarios visibles para la clave (activas, canceladas, reprogramadas). Respuesta `{ data: [...], next_cursor }`. Hoy solo existe `GET /bookings?external_ref=`; se añade este modo.
4. **Webhook saliente para todos los eventos.** Hoy solo avisa de cambios hechos fuera de la API. Para la clave de Xtrategy360 debe avisar de `booking.created | rescheduled | cancelled` **con independencia del origen** (web, API, panel). Se añade el flag `notify_all_sources: true` en `PUT /webhook`.
5. **Clave de API por agencia para Xtrategy360**, con prefijo `pc_live_` y alcance de lectura + webhook. Se crea desde la pantalla de claves (pendiente en Calendar) o por SQL mientras no exista. *(1.1)* El receptor lo configura **Xtrategy360 con su propia clave** mediante `PUT /webhook { url, notify_all_sources: true }`; la respuesta trae el `secret` de firma una sola vez (`GET /webhook` no lo repite): guardarlo en el acto en Supabase Vault.

Precisiones 1.1 del listado incremental: `updated_since` es inclusivo (`>=`); `limit` por defecto 100; con `cursor` no hace falta repetir `updated_since`; `next_cursor = null` cuando no hay más; no incluye citas en creación (`pending`), que aparecen al confirmarse; incluye citas de negocios desactivados. **Regla de pull:** pedir desde `max(updated_at) recibido − 2 minutos`; la idempotencia por `(source, source_id)` absorbe las repeticiones.

**URL base de la API** *(1.1.1)*: `https://calendars360.ai/api/v1`; durante la transición sigue respondiendo `https://app-calendar-gold.vercel.app/api/v1` (las rutas `/api/…` **no** se redirigen con 301 porque los POST no siguen redirecciones; todo lo demás sí). Xtrategy360 usa siempre el dominio nuevo.

### 3.2 Objeto de reserva (lo que Xtrategy360 recibe)

Tanto el listado como el webhook entregan el mismo objeto:

```json
{
  "id": "uuid",
  "status": "confirmed | cancelled | rescheduled",
  "source": "web | api",
  "client_id": "uuid",
  "client_slug": "lafocaccia",
  "business_id": "uuid | null",
  "event_type_id": "uuid",
  "event_type_name": "Reserva de mesa",
  "start_at": "2026-10-04T20:30:00+01:00",
  "end_at":   "2026-10-04T22:00:00+01:00",
  "timezone": "Atlantic/Canary",
  "invitee": { "name": "…", "email": "…", "phone": "… | null", "timezone": "Europe/Madrid" },
  "answers": { "…": "…" },
  "external_ref": { "…": "…" },
  "attribution": { "page_url": "…", "referrer": "…", "utm": { "…": "…" }, "captured_at": "…" },
  "created_at": "…", "updated_at": "…", "cancelled_at": "… | null",
  "manage_url": "https://…/cita/<token>"
}
```

Fechas siempre ISO 8601 con desfase (regla ya vigente en Calendar). `business_id` puede ser `null` en transición: Xtrategy360 resuelve por `business_links(app='calendar', external_id=client_id)`.

*(1.1)* El objeto real es un **superconjunto** del anterior: conserva además los campos previos de la API v1 (`calendar_id`, `service_id`, `start`, `end`, `attendee`, `manage`, `professional`, `notes`, `cancel_reason`). Xtrategy360 usa los del contrato e ignora el resto. El `status` `rescheduled` se devuelve como tal.

*(1.3)* La atribución de las reservas web (embebidas o por enlace directo en `calendars360.ai`) sigue la **Atribución común de la suite** (sección al final de este contrato): `captured_at` es el momento de la **reserva** (ya no el del primer contacto), con desfase explícito; el primer contacto va en `first_touch_at`.

*(1.1)* **Atribución web y tiempos:** la cita la crea Nylas y la atribución la envía el navegador aparte; el aviso `booking.created` de una reserva web sale ~4 s después para incluirla. Si la atribución llega más tarde, cambia `updated_at` y la recoge el pull (no hay aviso específico). La cookie `ips_utm` guarda el **primer contacto** y no se sobrescribe; unos UTM en la URL mandan en esa visita (formato y atributos en la sección común).

*(1.5, ficha CB-11)* **Página pública de `calendars360.ai`:** sirve a más de un negocio y aplica la regla 7 de la sección común por la vía de no usar la cookie: no lee ni escribe `ips_utm` en ese dominio, los `utm` salen solo de la URL de la visita y `first_touch_at` va `null`; la atribución de la visita se guarda separada por negocio. `embed.js` en la web del negocio no cambia: usa la cookie del dominio del negocio (regla 5) y pasa esa atribución a la página del iframe, que no toca la cookie de `calendars360.ai`.

### 3.3 Mapeo en Xtrategy360

| Calendar | `conversions` |
|---|---|
| `id` | `source_id` (con `source = 'calendar'`) |
| `status` | `status` (`confirmed`, `cancelled`, `rescheduled`; `completed`/`no_show` quedan para cuando Calendar marque asistencia) |
| `start_at` | `occurred_at` |
| `external_ref.lead_id` | `lead_id` (busca `leads(source='chatbots', source_id=…)`) |
| `external_ref.campaign_id` o `attribution.utm.campaign` | `campaign_id` (por `campaigns.code`) |
| `external_ref.asset_id` o `attribution.utm.content` | `asset_id` (por `assets.utm_content` dentro de la campaña) |
| objeto completo | `raw` |

`type = 'booking'`. `attribution_method`: `external_ref` si vino por ahí, `utm` si vino por UTM, `inferred` si solo hay referrer, `none` en otro caso.

### 3.4 Transporte

- **Pull** cada 5 minutos con `updated_since = cursor` (guardado en `ingest_cursors(source='calendar_bookings')`), red de seguridad.
- **Webhook** como acelerador: Xtrategy360 expone `POST /api/webhooks/calendar`, verifica la firma `t=<epoch>,v1=HMAC-SHA256(secreto, "t.cuerpo")` y rechaza si `t` supera 5 minutos. Procesa con el mismo `upsert` que el pull. Responde `200` en menos de 5 s; el trabajo pesado va en cola. *(1.1)* El sobre lleva `event`, `occurred_at` y `data` (el objeto de cita) más `id` (identifica el **aviso**, uno por envío), `type` (= `event`) y `created_at` (instante del envío). La identidad de la cita es `data.id`. Reintentos del emisor: 3 (inmediato, 1 s, 3 s), 5 s de espera cada uno, firma recalculada en cada intento. *(1.2)* La firma viaja en la cabecera **`X-PremiumCalendar-Signature`** (formato `t=<epoch>,v1=<hex>`) y el tipo de evento en **`X-PremiumCalendar-Event`**; los nombres de cabecera se conservan tras el cambio a Calendars360. El receptor se registra en `PUT https://calendars360.ai/api/v1/webhook`.
- Una reserva que llega por webhook y luego por pull es la misma fila: idempotencia por `(source, source_id)`.

### 3.5 Bots que reservan (Chatbots → Calendar, Fase 2)

Cuando Premium Chatbots reserve por la API de Calendar en nombre de un lead, **debe** enviar `external_ref` con `lead_id`, `business_id` y, si el lead trae atribución, `campaign_id`/`asset_id`. Así la cadena campaña → lead → reserva queda cerrada sin inferencias. Se documenta aquí para que Chatbots lo implemente cuando llegue el momento.

## 4. Landing pages y otros emisores → Xtrategy360 (endpoint genérico)

Para fuentes sin contrato propio (SaaS de landings, formularios, integraciones n8n), Xtrategy360 expone un endpoint de ingesta:

```
POST https://<xtrategy360>/api/v1/conversions
Authorization: Bearer xt_live_…          (clave de api_keys, con scope conversions:write)
Idempotency-Key: <uuid generado por el emisor>
Content-Type: application/json
```

```json
{
  "source": "landing",
  "source_id": "id estable de la conversión en el emisor",
  "type": "form | purchase | call | whatsapp | signup | other",
  "status": "confirmed",
  "occurred_at": "2026-10-04T18:02:00+01:00",
  "business_id": "uuid",
  "value": 45.00, "currency": "EUR",
  "contact": { "name": "…", "email": "…", "phone": "…" },
  "attribution": { "page_url": "…", "referrer": "…", "utm": { "…": "…" } },
  "external_ref": { "…": "…" },
  "raw": { "…": "…" }
}
```

Reglas:
- `source` + `source_id` obligatorios y estables. `business_id` obligatorio (el SaaS de landings lo llevará configurado por página/negocio).
- Respuesta `201 { conversion_id, attribution_method }`; repetición con la misma `Idempotency-Key` devuelve `200` con `Idempotent-Replayed: true`.
- Errores con `{ error: { code, message, retryable }, request_id }`; códigos estables: `unauthorized`, `invalid_request`, `business_not_found`, `campaign_not_found` (no bloquea: se guarda con `attribution_method = none` y se avisa), `idempotency_key_reused`, `internal_error`.
- Si el emisor solo sabe hacer webhooks con formato fijo (caso típico de un SaaS), n8n **traduce** al formato anterior y firma; la lógica de negocio sigue en Xtrategy360.
- Criterio para elegir el SaaS de landings: debe conservar los `utm_*` de entrada y enviarlos en el webhook de conversión, y aceptar un campo oculto o configuración por página para `business_id`.

## 5. Reglas de consumo para Xtrategy360

1. Nunca inferir `business_id` por nombre de negocio: solo por `business_id` o por `business_links`.
2. No descartar una conversión por contacto inválido; validar y conservar.
3. `occurred_at` es el instante del hecho (inicio de la cita, envío del formulario), no el de la ingesta.
4. Una cancelación no borra: cambia `status` y conserva la fila para medir tasa de cancelación.
5. El `value` solo se rellena si el emisor lo envía; nunca se estima.
6. Toda conversión sin `campaign_id` cuenta igualmente en `conversions_total`; la atribución es progresiva, no una condición de registro.
7. *(1.2, sustituye al límite de 1.1)* **Cambios hechos en el calendario del profesional se detectan** (anexo PC-01c): si el invitado rechaza la invitación de Google, la cita pasa a `cancelled` con `cancel_reason = "El invitado rechazó la invitación del calendario"`; si el profesional borra el evento, `cancelled` con `cancel_reason = "El profesional eliminó el evento de su calendario"`; si lo mueve de hora, `rescheduled` con `start_at`/`end_at` nuevos. Llegan por aviso y por listado (cambia `updated_at`), con segundos o pocos minutos de retraso. Un rechazo es definitivo. Las citas pasadas no se tocan. **`cancel_reason` distingue el origen de la cancelación** (visitante por enlace o API, rechazo de invitación, borrado por el profesional); Xtrategy360 lo conserva en `conversions.raw` y lo usa para desglosar `booking_cancel_rate`.

## Atribución común de la suite *(sección idéntica en CONTRATO_LEADS 1.4 y CONTRATO_CONVERSIONES 1.5)*

Todo emisor que capture atribución web (widget de Chatbots360, `embed.js` y página pública de Calendars360, landings) sigue esta regla:

**Objeto `attribution`**
```json
{
  "page_url": "https://…",
  "referrer": "https://… | null",
  "utm": { "source": "…|null", "medium": "…|null", "campaign": "…|null", "content": "…|null", "term": "…|null" },
  "captured_at": "2026-10-03T17:42:11+01:00",
  "first_touch_at": "2026-09-29T10:05:00+01:00 | null",
  "widget_version": "opcional",
  "whatsapp": {
    "ref": "H8H3JAB",
    "ctwa": {
      "source_id": "120211234567890123",
      "source_type": "ad",
      "source_url": "https://fb.me/…",
      "headline": "Tasación gratuita",
      "body": "…",
      "ctwa_clid": "…"
    }
  }
}
```

1. **Valores UTM:** se aplica `trim()`, sin cambiar mayúsculas ni minúsculas, y se recortan a 200 caracteres. Un valor vacío tras `trim()` es `null`. Xtrategy360 compara en minúsculas al atribuir (`campaigns.code`, `assets.utm_content`).
2. **`captured_at`:** instante del **evento** que genera el registro (inicio de la conversación en Chatbots360, creación de la reserva en Calendars360), en ISO 8601 **con desfase explícito**. Xtrategy360 acepta `Z` como equivalente a `+00:00`, pero los emisores envían desfase.
3. **`first_touch_at`:** el `captured_at` guardado en la cookie `ips_utm` (primer contacto con UTM en ese dominio). `null` si no había cookie o si no se usa (regla 7).
4. **Origen de los `utm`:** si la URL de la visita trae `utm_*`, mandan esos; si no, los de la cookie; si no hay ninguno, todos `null`. `page_url` y `referrer` se envían siempre.
5. **Cookie `ips_utm`** (compartida entre apps en el mismo dominio; en un dominio que sirve a más de un negocio, regla 7): valor JSON `{"utm": {…}, "captured_at": "<ISO con desfase>"}`, atributos `max-age=2592000; path=/; SameSite=Lax` y `Secure` en https. **Se escribe solo si no existe** (primer contacto) y **nunca se sobrescribe**; unos UTM en la URL mandan en esa visita sin tocarla. Los emisores leen también el formato plano antiguo del widget 1.1.0 por compatibilidad.
6. **Bloque `whatsapp`** *(LEADS 1.3 / CONVERSIONES 1.4)*: **opcional**, solo aparece en registros con `channel = "whatsapp"`; en los demás canales se omite (no se envía vacío ni `null`). Dentro de él, `ref` y `ctwa` son opcionales e independientes. `ref` es la referencia del enlace trazado de Xtrategy360 (`[A-Z2-9]{6,12}`), capturada por el emisor en el primer mensaje del visitante que la contenga y nunca sobrescrita; el emisor la retira del texto antes de procesarlo. `ctwa` es el objeto `referral` de un anuncio click-to-WhatsApp de Meta, copiado del primer mensaje de la conversación con los nombres de la API Cloud (`source_id`, `source_type`, `source_url`, `headline`, `body`, `ctwa_clid`) sea cual sea el transporte, y nunca sobrescrito. Xtrategy360 atribuye con `ref` (`attribution_method = wa_ref`) o con `ctwa.source_id` (`attribution_method = ctwa`). En `page_url`, `referrer`, `utm` y `first_touch_at` el canal de WhatsApp envía `null`; `captured_at` es el instante del primer mensaje.
7. **Excepción en dominios compartidos** *(LEADS 1.4 / CONVERSIONES 1.5, ficha CB-11)*: en un dominio que sirve a más de un negocio, como las páginas públicas de `chatbots360.ai` y `calendars360.ai`, la cookie `ips_utm` **no se comparte entre negocios**. El emisor la guarda y la lee por negocio. Si no puede separarla, no la usa en ese dominio, tampoco cuando la página se muestra en un iframe dentro de la web del negocio: mandan solo los `utm_*` de la URL de la visita y `first_touch_at` va `null`. En el dominio propio de un negocio, la regla 5 no cambia. Si el script instalado en la web del negocio lee su propia cookie según la regla 5 y pasa esa atribución a la página del iframe, esa atribución sí vale. Xtrategy360 solo atribuye a campañas del mismo negocio, así que un `utm.campaign` ajeno queda sin atribuir; aun así, no debe llegar.

## 6. Evolución

Cambios menores → 1.x. Cambios de forma del objeto o de la ruta → 2.0, con periodo de convivencia.

### Registro de cambios

| Versión | Fecha | Cambio |
|---|---|---|
| 1.5 | 23 dic. 2026 | Ficha CB-11: excepción de la cookie `ips_utm` en dominios que sirven a más de un negocio. Nueva regla 7 en la sección común (idéntica en LEADS 1.4; texto acordado con C-Chatbots y C-Calendars) y precisiones en las reglas 3 y 5; nota en §3: la página pública de `calendars360.ai` deja de usar la cookie y `embed.js` no cambia. Cabecera al día (`CONTRATO_BUSINESS_ID` v1.2). Sin cambios en el objeto ni en el transporte |
| 1.4 | 16 oct. 2026 | Sección «Atribución común de la suite» actualizada, idéntica a CONTRATO_LEADS 1.3: nuevo bloque opcional `whatsapp` (`ref` de enlaces trazados y `ctwa` de anuncios click-to-WhatsApp), solo en registros con `channel = "whatsapp"`. Cambio informativo para Calendars360: no requiere trabajo mientras no emita registros de WhatsApp |
| 1.3.1 | 28 sept. 2026 | Aclaración de `first_touch_at` en la visita que crea la cookie; en reservas por API, `captured_at` es siempre la creación de la reserva (se ignora si el integrador lo envía) y `first_touch_at` se respeta solo con zona horaria |
| 1.3 | 28 sept. 2026 | Atribución común de la suite (idéntica en LEADS 1.2): normalización UTM (`trim`, ≤200), `captured_at` = momento de la reserva con desfase (antes, primer contacto en UTC `Z`), nuevo `first_touch_at`, cookie `ips_utm` compartida documentada |
| 1.0 | 23 sept. 2026 | Contrato inicial: convención de atribución, listado incremental y webhook total en Calendar, endpoint genérico de conversiones |
| 1.2 | 28 sept. 2026 | Cierre PC-02 y anexo PC-01c: las cancelaciones y cambios hechos en el calendario del profesional se detectan (`cancel_reason` con origen); cabeceras `X-PremiumCalendar-Signature`/`-Event`; registro del receptor en `calendars360.ai`; `/api` sin redirección desde el dominio antiguo |
| 1.1.1 | 24 sept. 2026 | Cosmético: nombres Calendars360/Chatbots360 y URL base `calendars360.ai` |
| 1.1 | 24 sept. 2026 | Cierre PC-01: objeto y sobre en superconjunto; `external_ref` texto u objeto; configuración del receptor por Xtrategy360 con su clave y secreto entregado una sola vez; precisiones del listado y regla de pull (−2 min); tiempos de la atribución web y cookie de primer contacto; reintentos del aviso; límite de cancelaciones no detectables |
