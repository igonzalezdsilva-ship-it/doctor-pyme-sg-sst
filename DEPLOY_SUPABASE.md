# Guía Paso a Paso desde 0: Conectar Doctor Pyme SG-SST con Supabase

Esta guía deja activo el **respaldo automático en tiempo real (Doble Escritura)** hacia **Supabase PostgreSQL + Supabase Storage** para garantizar **cero pérdida de datos** en producción (Render) y en local.

---

## Paso 1: Crear el proyecto en Supabase (desde 0)
1. Ingresa a [https://supabase.com/dashboard](https://supabase.com/dashboard) e inicia sesión.
2. Haz clic en **New Project**.
3. Configura:
   - **Name:** `doctor-pyme-sg-sst`
   - **Database Password:** genera una contraseña segura y guárdala en un gestor de contraseñas.
   - **Region:** elige la más cercana a Render/Colombia (por ejemplo `East US (North Virginia)` o `West US (Oregon)` según tu región de Render).
4. Espera ~2 minutos a que Supabase termine de aprovisionar el proyecto.

---

## Paso 2: Crear las tablas, seguridad RLS y bucket privado
1. En el menú izquierdo de Supabase, entra a **SQL Editor** → **New query**.
2. Abre el archivo local `db/migrations/005_supabase_backup_storage.sql`, copia **todo su contenido** y pégalo en el SQL Editor.
3. Haz clic en **Run** (o `Cmd + Enter`).
4. Verifica que respondió `Success`:
   - En **Table Editor** deben aparecer 4 tablas con RLS activo:
     - `sg_sst_live_state` (estado vivo comprimido GZIP-9 + SHA-256)
     - `sg_sst_state_snapshots` (historial de snapshots para rollback)
     - `sg_sst_audit_log` (bitácora legal inmutable Append-Only)
     - `sg_sst_storage_files` (índice de soportes deduplicados)
   - En **Storage** debe aparecer el bucket privado **`sg-sst-storage`**.

---

## Paso 3: Obtener tus credenciales seguras de servidor
1. En Supabase, ve a **Project Settings (ícono de engranaje)** → **API** (o **Data API / API Keys**).
2. Copia únicamente estos dos valores:
   - **Project URL** → será `SUPABASE_URL` (ejemplo: `https://abcdefghijkl.supabase.co`).
   - **service_role secret key** (bajo *Project API keys* o *Secret keys*) → será `SUPABASE_SERVICE_ROLE_KEY`.

> **Importante:** Nunca pegues `SUPABASE_SERVICE_ROLE_KEY` en archivos del frontend (`js/`) ni en Git. Solo vive en variables de entorno del servidor (Render / terminal local).

---

## Paso 4: Ejecutar la migración y verificación inicial
Desde tu terminal en la carpeta `sg-sst-app`, ejecuta:

```bash
cd /Users/ivanda/.gemini/antigravity/scratch/sg-sst-app

SUPABASE_URL="https://TU-PROYECTO.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="TU_SERVICE_ROLE_KEY" \
ruby scripts/sync_to_supabase.rb
```

Este script:
1. Verifica la conexión con PostgreSQL en Supabase.
2. Sube `data/database.json` comprimido (GZIP nivel 9) a `sg_sst_live_state` y crea un snapshot inicial **protegido (`pinned = true`)** en `sg_sst_state_snapshots`.
3. Descarga de vuelta el estado y comprueba el **SHA-256 bit-a-bit**.
4. Sube todos los soportes existentes de `data/storage/` y `data/uploads/` al bucket privado `sg-sst-storage`.
5. Replica los eventos de auditoría de `data/audit_log.jsonl` en `sg_sst_audit_log`.

---

## Paso 5: Activar las variables de entorno en Render (Producción)
1. Sube estos cambios a GitHub (`git push origin main`).
2. Entra a **Render Dashboard** → servicio **`doctor-pyme-sg-sst`** → **Environment**.
3. Agrega (o verifica) las variables:
   - `SUPABASE_URL` = `https://TU-PROYECTO.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = `TU_SERVICE_ROLE_KEY`
   - `SUPABASE_STORAGE_BUCKET` = `sg-sst-storage`
   - `SUPABASE_SNAPSHOT_INTERVAL_SEC` = `180`
   - `SUPABASE_SNAPSHOT_KEEP` = `60`
   - `SUPABASE_AUTO_RESTORE` = `true`
4. Haz clic en **Save Changes** (Render reiniciará el servicio).

---

## Paso 6: Verificar que producción ya está protegida
Abre en el navegador o con `curl`:

```bash
curl -s "https://doctorpyme.co/api/supabase/status?ping=1" | jq
```

Debes ver:
- `"enabled": true`
- `"worker_alive": true`
- `"connected": true`

### ¿Qué pasa automáticamente a partir de ahora?
- **Cada guardado** (SG-SST, Evaluaciones, Minero-Ambiental, Compensación, SaaS Admin) escribe atómicamente en disco y replica automáticamente a **Supabase Postgres + Storage**.
- **Cada archivo/evidencia/firma** subido pasa por compresión WebP/PDF/H.264, se deduplica por SHA-256 y se sube al bucket privado `sg-sst-storage`. Si algún día faltara en disco, se recupera automáticamente desde Supabase al solicitarlo.
- **Snapshots históricos:** cada 3 minutos (si hubo cambios) se crea una copia `.json.gz` versionada (retiene los últimos 60 + todos los `pinned`).
- **Auto-recuperación en desastre:** si el disco de Render llegara a borrarse o quedar vacío, al arrancar `server.rb` restaura automáticamente desde `sg_sst_live_state` antes de tocar cualquier dato semilla.
- **Endpoints de administración disponibles:**
  - `GET /api/supabase/status?ping=1` — estado de sincronización y prueba de conexión.
  - `GET /api/supabase/snapshots` — historial de puntos de restauración en Supabase.
  - `POST /api/supabase/sync-now` *(JWT Super Admin)* — fuerza respaldo y snapshot inmediato.
  - `POST /api/supabase/restore` *(JWT Super Admin)* — restaura `database.json` desde `live` o un `snapshot_name` específico (creando respaldo local previo).
