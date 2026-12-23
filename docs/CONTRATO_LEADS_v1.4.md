# Contrato · Leads — Premium Chatbots → Xtrategy360

**Versión 1.4** · 23 de diciembre de 2026 · Ideas Premium Solutions
**Emisor:** Premium Chatbots (capta el lead). **Consumidor:** Xtrategy360 (lo registra, lo atribuye y lo mide).

> Única fuente de verdad sobre cómo Premium Chatbots entrega leads a Xtrategy360. Debe estar, idéntico, en los proyectos de Premium Chatbots y Xtrategy360 y en el repositorio de ambas apps (`/docs/`). Sustituye íntegramente a la versión 1.3. Si cambia, se cambia aquí primero y se sube la versión. Se apoya en `XTRATEGY360_Decisiones_Cerradas_v1` y `CONTRATO_BUSINESS_ID` v1.2.

> **Nombres (sept. 2026):** Premium Calendar pasa a llamarse **Calendars360** (`calendars360.ai`) y Premium Chatbots **Chatbots360** (`chatbots360.ai`). Los identificadores internos de este contrato no cambian.

---

## 1. Vocabulario

| Término | Significado |
|---|---|
| **Negocio** | El cliente de la agencia; en Chatbots es el `tenant`. Identificado en la suite por `business_id` |
| **Lead** | La **persona** que el bot captó en una conversación. Pertenece a un negocio. Identificado por `leads.id` |
| **Agencia** | Quien opera el bot y gestiona comercialmente el lead. Identificada por `agency_slug` |

Un lead **nunca** lleva `business_id` propio: lleva el del negocio al que pertenece.

## 2. Reparto de responsabilidades

| Premium Chatbots | Xtrategy360 |
|---|---|
| Crea el lead (agente en n8n) | Nunca inserta ni borra en `leads` |
| Gestiona su estado comercial (`status`) desde el panel de la agencia | Nunca toca `status` |
| Expone la vista `leads_para_sincronizar_v1` | Lee solo esa vista, nunca la tabla |
| Filtra leads de prueba (`is_test`) y ya entregados | No intenta ver más de lo que la vista expone |
| Captura la atribución en el widget (§5) y, en WhatsApp, en el canal (§5.1) | Atribuye el lead a campaña y activo |
| Expone dos funciones RPC para marcar el resultado (§4.3) | Marca cada lead como `synced` o `error` mediante esas funciones |

## 3. Qué se entrega: la vista `leads_para_sincronizar_v1`

Sustituye a `leads_para_sincronizar`. *(1.4)* Xtrategy360 lee solo la `_v1` y su rol ya no tiene acceso a la antigua, que se retira. Versionar la vista permite evolucionar la tabla sin romper al consumidor.

```sql
create or replace view public.leads_para_sincronizar_v1
with (security_invoker = false)   -- la lee un rol dedicado; ver §4
as
select
  l.id,
  l.tenant_id,
  t.slug                          as tenant_slug,
  t.business_id,                  -- nuevo (CONTRATO_BUSINESS_ID 1.1); puede ser null en transición
  l.conversation_id,
  l.channel,
  l.first_name, l.last_name, l.email, l.phone, l.company, l.role_title,
  l.country, l.language, l.need,
  l.contact_channel_authorized,
  l.appointment_type, l.booking_link_shared, l.phone_verified,
  l.summary,
  l.status,
  l.metadata -> 'attribution'     as attribution,   -- ver §5
  l.sync_status,                  -- 1.1: 'pending' | 'error'
  l.sync_error,                   -- 1.1: motivo del último fallo, si lo hubo
  l.created_at,
  l.updated_at
from public.leads l
join public.tenants t on t.id = l.tenant_id
where not l.is_test
  and l.sync_status in ('pending','error')
  and (t.lead_destination ->> 'type') = 'xtrategy360';

-- 1.1: la vista no usa security_invoker, así que se cierra a los usuarios del panel
revoke all on public.leads_para_sincronizar_v1 from anon, authenticated;
```

Reglas:
- **`not is_test`**: los leads de **enlaces de prueba o de tenants en modo prueba** (`tenants.is_test = true`) nunca salen. Los tenants nuevos nacen en modo prueba y la agencia lo desactiva al pasar el bot a producción; lo creado durante la configuración no se reclasifica. No desactivar el filtro "para ver más datos".
- **`sync_status in ('pending','error')`** *(1.1)*: lo no entregado y lo que falló. Al marcarse `synced` desaparece de la vista. Un lead en `error` sigue visible con su `sync_error` para que Xtrategy360 lo reintente con espera creciente y la agencia vea el motivo en su panel.
- *(1.4, ficha CB-09)* **Un lead ya entregado puede volver a salir**, con el mismo `id` y en `pending`, cuando se verifica su teléfono por WhatsApp. Cambian `phone`, `phone_verified`, `appointment_type` y `booking_link_shared`, además de `sync_status` y `updated_at`. `status` llega con su valor de ese momento, que la agencia puede haber cambiado. `channel`, `conversation_id` y `attribution` no cambian: siguen siendo los de la web. Lo normal son unos minutos, pero **no hay plazo máximo**: cada código vale 30 minutos y se puede pedir otro, incluso otro día en el mismo chat. Xtrategy360 lo actualiza sin duplicarlo (§6.2).
- **`lead_destination.type = 'xtrategy360'`**: permite que un tenant envíe sus leads a otro destino sin tocar la vista.
- `updated_at` se expone para que Xtrategy360 pueda ordenar y paginar de forma estable.

### 3.1 Campo por campo

Los marcados con \* los rellena el agente solo si la conversación da pie: pueden llegar vacíos. *(1.4)* Un lead web trae al menos email o teléfono, pero puede faltar cualquiera de los dos, y también el nombre.

| Campo | Tipo | Notas para Xtrategy360 |
|---|---|---|
| `id` | uuid | **Clave de deduplicación.** Mismo `id` = mismo lead, siempre |
| `tenant_id` / `tenant_slug` | uuid / text | El negocio, en clave interna de Chatbots. `tenant_slug` es inmutable |
| `business_id` | uuid | El negocio, en clave de la suite. Si es `null`, Xtrategy360 resuelve por `tenant_slug` en `business_links` y avisa |
| `conversation_id` | uuid | Puede ser `null` |
| `channel` | text | `web` \| `whatsapp` \| `messenger` \| `instagram`. Hoy llegan `web` y `whatsapp` |
| `first_name`, `last_name` \* | text | Tal como lo dijo el visitante |
| `email` \* | text | **Sin verificar.** Validar en destino; no descartar el lead |
| `phone` \* | text | **Sin normalizar.** Normalizar a E.164 en destino; no descartar el lead. *(1.4, ficha CB-09)* Con `phone_verified = true` va siempre en formato internacional, con `+` y prefijo de país (un número de México llega como `+52` y 10 cifras). Con `false` puede llegar como lo tecleó el visitante. **Es opcional en WhatsApp:** falta si la persona oculta su número con un nombre de usuario; el lead llega entonces con el email o con el teléfono que haya dado, sin verificar |
| `company`, `role_title`, `language` \* | text | *(1.4)* `role_title` (cargo) llega si la persona lo dice |
| `country` \* | text | *(1.4)* ISO 3166-1 de dos letras en mayúsculas (`MX`, `PA`, `ES`) o `null`. Es el país que dice la persona, nunca deducido del prefijo. Solo llega si el bot lo pregunta o la persona lo menciona; puede ser `null` en cualquier negocio |
| `need` \* | text | Lo que el visitante quiere. El campo más valioso. Texto libre en el idioma del visitante |
| `contact_channel_authorized` \* | text | `whatsapp` \| `phone` \| `email`. **Es consentimiento**, no preferencia. Respetarlo |
| `appointment_type` \* | text | `virtual` \| `phone` |
| `booking_link_shared` | bool | El bot dio el enlace de agenda. No implica reserva |
| `phone_verified` | bool | *(1.4, ficha CB-09)* `true` = la persona escribió por WhatsApp desde ese número. `false` = sin comprobar, no que el número sea falso. Siempre `false` hasta que la CB-09 esté en producción; C-Chatbots avisará |
| `summary` \* | text | Resumen de la conversación por el agente |
| `status` | text | Estado comercial de la agencia (`new`, `contacted`, `qualified`, `discarded`). Solo lectura |
| `attribution` | jsonb | Ver §5 y la sección común. Puede ser `null` en conversaciones anteriores al despliegue. *(1.3)* En leads con `channel = 'whatsapp'` puede incluir el bloque `whatsapp` |
| `sync_status` | text | `pending` \| `error` *(1.1)* |
| `sync_error` | text | Motivo legible del último fallo; `null` si nunca falló *(1.1)* |
| `created_at`, `updated_at` | timestamptz | |

## 4. Acceso: rol dedicado servido por PostgREST

Regla de la suite: lecturas por vista + rol dedicado **servido por PostgREST**, nunca conexión directa a Postgres, nunca `service_role`.

### 4.1 En Premium Chatbots (migración)

```sql
-- Rol sin login: solo se usa vía JWT
create role xtrategy360 nologin;
grant xtrategy360 to authenticator;           -- permite que PostgREST asuma el rol
grant usage on schema public to xtrategy360;
grant select on public.leads_para_sincronizar_v1 to xtrategy360;
-- Nada más: ni tablas, ni otras vistas, ni update directo.
```

La vista se crea **sin** `security_invoker` (o con `security_definer` según la versión), porque el rol `xtrategy360` no tiene acceso a `leads` ni `tenants`: solo a la vista. Comprobar tras la migración que `select * from tenants` con ese rol falla.

### 4.2 Credencial

Un **JWT firmado con el secreto JWT del proyecto de Chatbots**, con `role: "xtrategy360"` y caducidad larga (12 meses), generado por el equipo de Chatbots y entregado por canal seguro. Xtrategy360 lo guarda en variables de entorno de Vercel (`CHATBOTS_PG_JWT`) junto con la URL REST del proyecto (`CHATBOTS_REST_URL`). Se rota anualmente o ante sospecha; revocar = cambiar el secreto JWT del rol o eliminar el rol.

Petición de lectura (paginada, estable):

```
GET {CHATBOTS_REST_URL}/rest/v1/leads_para_sincronizar_v1
    ?order=updated_at.asc,id.asc&limit=200
Authorization: Bearer {CHATBOTS_PG_JWT}
apikey: {CHATBOTS_ANON_KEY}
```

### 4.3 Escritura de vuelta: dos funciones RPC

Xtrategy360 **no** tiene `update` sobre `leads`. Marca el resultado llamando a funciones `security definer` que solo pueden tocar las cuatro columnas de sincronización:

```sql
create or replace function public.marcar_lead_sincronizado(
  p_lead_id uuid, p_external_ref jsonb)
returns void language sql security definer set search_path = public as $$
  update public.leads
     set sync_status = 'synced', synced_at = now(),
         external_ref = p_external_ref, sync_error = null
   where id = p_lead_id and sync_status <> 'synced';
$$;

create or replace function public.marcar_lead_error(
  p_lead_id uuid, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.leads
     set sync_status = 'error', sync_error = left(p_error, 500)
   where id = p_lead_id and sync_status <> 'synced';
$$;

revoke all on function public.marcar_lead_sincronizado(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.marcar_lead_error(uuid, text) from public, anon, authenticated;
grant execute on function public.marcar_lead_sincronizado(uuid, jsonb) to xtrategy360;
grant execute on function public.marcar_lead_error(uuid, text) to xtrategy360;
```

`external_ref` que escribe Xtrategy360:

```json
{ "xtrategy360_lead_id": "uuid", "business_id": "uuid", "synced_by": "xtrategy360", "contract": "leads-1.4" }
```

`sync_error` se muestra en el panel de la agencia: escribir motivos legibles ("business_id sin correspondencia en Xtrategy360"), no trazas.

*(1.1)* `marcar_lead_error` deja el lead en `sync_status = 'error'`; como la vista incluye ese estado, el lead **sigue siendo visible y se reintenta**. `marcar_lead_sincronizado` limpia `sync_error` al resolverse.

*(1.4, ficha CB-09)* Si el teléfono se verificó en los 5 minutos anteriores, `marcar_lead_sincronizado` deja el lead en `pending` y vuelve a salir en el ciclo siguiente. Evita perder la verificación si el lead se leyó justo antes. Xtrategy360 no tiene que hacer nada distinto.

## 5. Atribución capturada en origen

El **widget** de Chatbots360 captura la atribución al **iniciar la conversación** y la propaga al lead en `leads.metadata.attribution`, según la **Atribución común de la suite** (sección al final de este contrato). `captured_at` es el inicio de la conversación; `first_touch_at`, el primer contacto guardado en la cookie. `utm.campaign` es el `code` de campaña de Xtrategy360. WhatsApp usa el bloque `whatsapp` (§5.1). Messenger e Instagram enviarán, cuando existan, el identificador de entrada de la plataforma en `attribution.entry_point`; hoy no lo envía ningún canal.

*(1.4, ficha CB-11)* La página pública `chatbots360.ai/chat/<alias>` sirve a más de un negocio y **no lee ni escribe** la cookie `ips_utm` (regla 7 de la sección común): los `utm` salen solo de la URL de la visita y `first_touch_at` va `null`. El widget instalado en la web del negocio no cambia (regla 5).

### 5.1 Canal de WhatsApp *(1.3, ficha CB-05)*

En el canal de WhatsApp no hay página ni cookie: la atribución se captura en la **capa de canal** de Chatbots360 (el workflow que recibe el webhook), antes de que el mensaje llegue al agente, y se guarda en `conversations.metadata.attribution.whatsapp`, de donde `registrar_lead` la copia al lead. El agente no ve la referencia ni sabe de atribución. Reglas:

1. **Referencia de enlace trazado (`ref`).** Xtrategy360 genera enlaces `wa.me` con un mensaje precargado que termina en una referencia, p. ej. `Hola, quiero pedir una tasación (ref H8H3JAB)`. El canal aplica `trim()` al texto y busca la expresión `/\(ref ([A-Z2-9]{6,12})\)/` (sensible a mayúsculas; el código usa solo mayúsculas y dígitos, sin `0`, `O`, `1` ni `I`) en **cada mensaje entrante del visitante hasta encontrar la primera**. Una vez guardada no se sobrescribe. El canal **elimina la marca `(ref …)` del texto** antes de pasarlo al agente; el texto limpio es el que queda en el historial (`messages`), y la referencia queda solo en los metadatos. Si el visitante borra la marca antes de enviar, no habrá referencia.
2. **Anuncios click-to-WhatsApp (`ctwa`).** Cuando la conversación empieza desde un anuncio de Meta, el **primer mensaje entrante** trae un objeto `referral`. El canal lo copia tal cual con los nombres de la API Cloud de Meta: `source_id`, `source_type`, `source_url`, `headline`, `body`, `ctwa_clid`. Se toma solo del primer mensaje y no se sobrescribe. Si WhatsApp entra por Twilio, los mismos datos llegan en sus parámetros `Referral*`; el canal los mapea a estos nombres.
3. `ref` y `ctwa` son opcionales: puede faltar uno, el otro o los dos. Una conversación sin ninguno produce un lead sin bloque `whatsapp`, igual que hoy. Los leads web no cambian.

## 6. Ciclo de sincronización (lado Xtrategy360)

1. Cron cada **5 minutos**. Lee la vista en lotes de 200, orden `updated_at, id`. Los leads con `sync_status = 'error'` se reintentan con espera creciente según el número de fallos (5 min, 30 min, 2 h, 24 h), que Xtrategy360 lleva en su propia tabla; los `pending` se procesan siempre.
2. Por cada fila: `upsert` en `public.leads` de Xtrategy360 por `(source='chatbots', source_id=id)`. Si ya existe, actualiza; no duplica. *(1.4, ficha CB-09)* Vale también para un lead ya entregado que vuelve a salir al verificarse su teléfono: se actualizan `phone`, `phone_verified`, `appointment_type` y `booking_link_shared`, y `status` con su valor de ese momento. Xtrategy360 conserva la campaña que el lead ya tenía (puede haberla corregido una persona) y no recupera los datos personales de un lead que ya anonimizó. Un destino externo (CRM) actualiza el mismo registro; no crea otro.
3. Resuelve el negocio: `business_id` → si es `null`, busca `business_links(app='chatbots', external_slug=tenant_slug)`. Si no hay correspondencia, llama a `marcar_lead_error` con motivo claro; el lead queda en `error`, visible en la vista y en el panel de la agencia, y se reintenta en ciclos posteriores.
4. Normaliza contacto (`email` minúsculas, `phone_e164`), valida y **conserva** el lead aunque falle la validación. *(1.4)* Un teléfono con `+` o `00` se toma tal cual. Sin prefijo, se completa con `country`; si `country` es `null`, con el país del negocio cuando opera en uno solo; si opera en varios, queda sin normalizar. Un número sin prefijo que no es válido en ese país también queda sin normalizar. Nunca se inventa un prefijo.
5. Atribuye: por `utm.campaign` → `campaigns.code`; si no, por `referrer` → canal inferido (`attribution_method = inferred`); si no, `none`. *(1.3)* En leads de WhatsApp: con `attribution.whatsapp.ref` localiza el enlace trazado y su campaña y activo (`attribution_method = wa_ref`); con `attribution.whatsapp.ctwa.source_id` localiza el anuncio en los datos de Meta Ads y su campaña (`attribution_method = ctwa`).
6. Llama a `marcar_lead_sincronizado`. Registra la corrida en `ingest_runs`.
7. Un error en un lead **no** detiene el lote.

Idempotencia total: repetir un ciclo entero no produce cambios.

## 7. Transición y compatibilidad

- Mientras `tenants.business_id` esté vacío para algún tenant, Xtrategy360 resuelve por `tenant_slug`. Cuando todos los tenants activos tengan `business_id`, se declara cerrada la transición y `business_id` pasa a `not null` en la vista (versión 1.1 de este contrato).
- `leads_para_sincronizar` (sin sufijo): *(1.4)* Xtrategy360 confirmó el 23 dic. 2026 que lee solo la `_v1`; Chatbots360 la elimina.
- **Push** (trigger + `pg_net` hacia un webhook de Xtrategy360) queda como acelerador opcional para Fase 2; el pull se mantiene siempre como red de seguridad.
- *(1.1)* Existe un **tenant de integración** `xtrategy-integracion` (sin modo prueba) para probar la ingesta de extremo a extremo sin tocar tenants reales. Sus leads se enlazan en Xtrategy360 a un negocio de pruebas.
- *(1.3)* El bloque `whatsapp` llega con el canal `Canal · WhatsApp` de Chatbots360, en producción desde el 16 oct. 2026.

## 8. Lo que este contrato no cubre

Estado comercial del lead (es de la agencia, en Chatbots), el proceso de verificación telefónica (es de Chatbots360, ficha CB-09; aquí solo llega su resultado en `phone_verified`), Messenger e Instagram, agendado desde el bot (irá contra Premium Calendar y se documentará en `CONTRATO_CONVERSIONES`), y cualquier envío del lead a un CRM externo (Fase 2, desde Xtrategy360).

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

## 9. Evolución

Cambios menores (campos nuevos opcionales) → 1.x, compatibles. Cambios mayores (renombrar, eliminar, cambiar tipo) → nueva vista `_v2` y contrato 2.0, conviviendo con `_v1` hasta que el consumidor migre.

### Registro de cambios

| Versión | Fecha | Cambio |
|---|---|---|
| 1.4 | 23 dic. 2026 | Ficha CB-11: excepción de la cookie `ips_utm` en dominios que sirven a más de un negocio. Nueva regla 7 en la sección común (idéntica en CONVERSIONES 1.5; texto acordado con C-Chatbots y C-Calendars) y precisiones en las reglas 3 y 5; nota en §5 sobre la página pública `chatbots360.ai/chat/<alias>`, que no usa la cookie. Ficha CB-09 (verificación del teléfono por WhatsApp): `phone_verified` deja de ser siempre `false`; un lead ya entregado puede volver a salir con el mismo `id` y se actualiza sin duplicar; el teléfono es opcional en leads de WhatsApp (§3, §3.1, §6.2 y §8); `marcar_lead_sincronizado` deja en `pending` un lead verificado en los 5 minutos anteriores (§4.3). Datos del lead: `country` en ISO de dos letras o `null`, `role_title` empieza a llegar, y un lead web trae al menos email o teléfono (§3.1); regla del teléfono sin prefijo (§6.4); al volver a llegar un lead se conservan su campaña y su anonimización (§6.2); ejemplo de `external_ref` al día (§4.3). Puesta al día: `channel` (web y WhatsApp), `entry_point`, canal de WhatsApp en producción, retirada de la vista antigua y `CONTRATO_BUSINESS_ID` v1.2. Sin cambios en la vista ni en la firma de las RPC |
| 1.3 | 15 oct. 2026 | Ficha CB-05: atribución del canal de WhatsApp. Nuevo bloque opcional `attribution.whatsapp` con `ref` (enlaces trazados de Xtrategy360) y `ctwa` (anuncios click-to-WhatsApp de Meta), capturado en la capa de canal y documentado en la sección común (idéntica en CONVERSIONES 1.4); nueva §5.1; `attribution_method` `wa_ref` y `ctwa` en §6.5. Sin cambios en la vista ni en las RPC |
| 1.2 | 28 sept. 2026 | Atribución común de la suite (idéntica en CONVERSIONES 1.3): normalización UTM (`trim`, ≤200), `captured_at` = evento con desfase, nuevo `first_touch_at`, cookie `ips_utm` compartida de primer contacto. Cierre CB-02: widget 1.2.0 en `chatbots360.ai` |
| 1.0 | 23 sept. 2026 | Contrato inicial: vista versionada, rol servido por PostgREST, RPC de marcado, atribución en origen |
| 1.1 | 23 sept. 2026 | Vista incluye `sync_status in ('pending','error')` y expone `sync_status`/`sync_error` (resuelve la contradicción §4.3/§6.3); reintento con espera creciente; `is_test` cubre tenants en modo prueba; `revoke` de vista y RPC a `anon`/`authenticated`; tenant de integración `xtrategy-integracion` |
