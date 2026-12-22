#!/usr/bin/env node
// =============================================================================
// AGENTE GUARDIÁN DE PERSISTENCIA (MONITOREO CONTINUO SIN IA) — DOCTOR PYME SST
// Verifica integridad real de escritura, Storage, actualización, borrado sin
// resurrección y apertura de Año Nuevo 100% en blanco sobre un tenant aislado.
// =============================================================================

import assert from 'node:assert/strict';

const BASE_URL = (process.env.WATCHDOG_BASE_URL || 'https://doctorpyme.co/sst').replace(/\/+$/, '');
const TENANT_ID = process.env.TEST_WATCHDOG_TENANT || 'emp-watchdog-qa';
const RUN_ID = `wd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const TEST_YEAR = '2027';
const BLANK_SST_YEAR = '2031';
const TEST_MONTH = 1;

const AUTH_HEADERS = { 'Content-Type': 'application/json', 'X-Tenant-Id': TENANT_ID };
if (process.env.WATCHDOG_AUTH_TOKEN) {
  AUTH_HEADERS['Authorization'] = `Bearer ${process.env.WATCHDOG_AUTH_TOKEN}`;
}

const results = [];
let createdEmployeeId = null;
let createdEvidenceId = null;

function apiUrl(path) {
  return `${BASE_URL}${path.startsWith('/') ? path : '/' + path}`;
}

async function reqJson(method, path, body = null) {
  const opts = { method, headers: { ...AUTH_HEADERS } };
  if (body !== null) opts.body = JSON.stringify(body);
  const resp = await fetch(apiUrl(path), opts);
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  return { status: resp.status, ok: resp.ok, json };
}

async function runTest(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - started;
    results.push({ name, status: 'PASS', ms, detail });
    console.log(`✅ [PASS] ${name} (${ms} ms)${detail ? ' — ' + detail : ''}`);
  } catch (err) {
    const ms = Date.now() - started;
    results.push({ name, status: 'FAIL', ms, error: err.message });
    console.error(`❌ [FAIL] ${name} (${ms} ms) — ${err.message}`);
  }
}

async function cleanup() {
  if (createdEmployeeId) {
    try {
      await reqJson('DELETE', `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}/employees/${encodeURIComponent(createdEmployeeId)}`);
    } catch { /* ignore */ }
  }
  if (createdEvidenceId) {
    try {
      await reqJson('POST', '/api/delete_evidence', { id: createdEvidenceId, user_id: 'watchdog-bot' });
    } catch { /* ignore */ }
  }
  try {
    await reqJson('DELETE', `/api/tenants/${encodeURIComponent(TENANT_ID)}/sst/vigencias/${BLANK_SST_YEAR}`);
  } catch { /* ignore */ }
}

async function main() {
  console.log('====================================================================');
  console.log(`🛡️  PERSISTENCE WATCHDOG — Doctor Pyme SG-SST`);
  console.log(`   Target URL : ${BASE_URL}`);
  console.log(`   Tenant QA  : ${TENANT_ID}`);
  console.log(`   Run ID     : ${RUN_ID}`);
  console.log('====================================================================');

  try {
    // -------------------------------------------------------------------------
    // PRUEBA 1: ESCRITURA + RECARGA COMPLETA (F5) + INTEGRIDAD STORAGE
    // -------------------------------------------------------------------------
    await runTest('Prueba 1: Escritura + Recarga F5 (BD + Storage)', async () => {
      // 1A. Crear registro en BD autoritativa (Personal Minero)
      const createEmp = await reqJson(
        'POST',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}/employees`,
        {
          employee_full_name: `WATCHDOG USER ${RUN_ID}`,
          document_id: `99${Date.now().toString().slice(-7)}`,
          mining_area: 'OPERACION',
          gender: 'HOMBRE',
          employment_type: 'PERMANENTE',
          job_group: 'OPERARIO_OBRERO',
          origin_region: 'BOGOTA_DC',
          in_social_security_pila: true
        }
      );
      assert.equal(createEmp.ok, true, `POST employee falló (HTTP ${createEmp.status}): ${JSON.stringify(createEmp.json)}`);
      createdEmployeeId = createEmp.json?.employee?.id;
      assert.ok(createdEmployeeId, 'POST employee no retornó employee.id');

      // 1B. Subir archivo de soporte real a /api/upload_evidence
      const sampleText = `Doctor Pyme Persistence Watchdog Evidence ${RUN_ID}`;
      const dataUrl = `data:text/plain;base64,${Buffer.from(sampleText, 'utf8').toString('base64')}`;
      const uploadEv = await reqJson('POST', '/api/upload_evidence', {
        companyId: TENANT_ID,
        tenant_id: TENANT_ID,
        numeral: '1.1.1',
        anio: TEST_YEAR,
        nombre: `watchdog_${RUN_ID}.txt`,
        tipo: 'text/plain',
        dataUrl,
        user_id: 'watchdog-bot'
      });
      assert.equal(uploadEv.ok, true, `POST /api/upload_evidence falló (HTTP ${uploadEv.status}): ${JSON.stringify(uploadEv.json)}`);
      createdEvidenceId = uploadEv.json?.evidencia?.id;
      const evidenceUrl = uploadEv.json?.evidencia?.url;
      assert.ok(createdEvidenceId && evidenceUrl, 'upload_evidence no retornó id y url de Storage');

      // 1C. Simular F5: lectura fresca desde servidor (BD + Storage)
      const reloadEmp = await reqJson(
        'GET',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}`
      );
      assert.equal(reloadEmp.ok, true, `GET reload personal falló (HTTP ${reloadEmp.status})`);
      const foundEmp = (reloadEmp.json?.employees || []).find((e) => e.id === createdEmployeeId);
      assert.ok(foundEmp, `El registro ${createdEmployeeId} desapareció tras recargar`);

      // Verificar descarga física del archivo desde Storage
      const storageUrl = evidenceUrl.startsWith('http')
        ? evidenceUrl
        : (evidenceUrl.startsWith('/sst/') ? `${BASE_URL.replace(/\/sst$/, '')}${evidenceUrl}` : `${BASE_URL}${evidenceUrl}`);
      const fileResp = await fetch(storageUrl, { headers: { ...AUTH_HEADERS } });
      assert.equal(fileResp.ok, true, `Descarga de Storage falló (HTTP ${fileResp.status}) en ${storageUrl}`);
      const downloadedText = await fileResp.text();
      assert.equal(downloadedText, sampleText, 'Contenido descargado de Storage no coincide con el archivo subido');

      return `emp=${createdEmployeeId}, evid=${createdEvidenceId}, storage=OK`;
    });

    // -------------------------------------------------------------------------
    // PRUEBA 2: ACTUALIZACIÓN + BORRADO REAL (SIN RESURRECCIÓN)
    // -------------------------------------------------------------------------
    await runTest('Prueba 2: Actualización y Borrado Real (Anti-Resurrección)', async () => {
      assert.ok(createdEmployeeId, 'Requiere Prueba 1 exitosa');
      const updatedName = `WATCHDOG EDITED ${RUN_ID}`;

      // 2A. Actualizar registro y recargar
      const upd = await reqJson(
        'PUT',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}/employees/${encodeURIComponent(createdEmployeeId)}`,
        {
          employee_full_name: updatedName,
          document_id: `99${Date.now().toString().slice(-7)}`,
          mining_area: 'MANTENIMIENTO',
          gender: 'MUJER'
        }
      );
      assert.equal(upd.ok, true, `PUT employee falló (HTTP ${upd.status}): ${JSON.stringify(upd.json)}`);

      const reloadAfterUpd = await reqJson(
        'GET',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}`
      );
      const editedEmp = (reloadAfterUpd.json?.employees || []).find((e) => e.id === createdEmployeeId);
      assert.ok(editedEmp && editedEmp.employee_full_name === updatedName, 'El cambio de edición no persistió tras recargar');

      // 2B. Eliminar registro, recargar y validar que NO reviva
      const delEmp = await reqJson(
        'DELETE',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}/employees/${encodeURIComponent(createdEmployeeId)}`
      );
      assert.equal(delEmp.ok, true, `DELETE employee falló (HTTP ${delEmp.status})`);

      const reloadAfterDel = await reqJson(
        'GET',
        `/api/tenants/${encodeURIComponent(TENANT_ID)}/minero-ambiental/${TEST_YEAR}/personal/${TEST_MONTH}`
      );
      const revivedEmp = (reloadAfterDel.json?.employees || []).find((e) => e.id === createdEmployeeId);
      assert.equal(revivedEmp, undefined, `RESURRECCIÓN DETECTADA: el registro ${createdEmployeeId} reapareció tras eliminarlo`);
      createdEmployeeId = null;

      // 2C. Soft-delete de evidencia y validar que no aparezca activa en la BD
      if (createdEvidenceId) {
        const delEv = await reqJson('POST', '/api/delete_evidence', { id: createdEvidenceId, user_id: 'watchdog-bot' });
        assert.equal(delEv.ok, true, `POST /api/delete_evidence falló (HTTP ${delEv.status})`);

        const dbReload = await reqJson('GET', `/api/tenants/${encodeURIComponent(TENANT_ID)}/sst/vigencias/${TEST_YEAR}`);
        assert.equal(dbReload.ok, true, `GET vigencias/${TEST_YEAR} falló (HTTP ${dbReload.status})`);
        assert.equal(dbReload.json.evidences_count, 0, `Evidencia eliminada sigue contando como activa (${dbReload.json.evidences_count})`);
        createdEvidenceId = null;
      }

      return 'update=OK, delete=OK, soft_delete_evidence=OK';
    });

    // -------------------------------------------------------------------------
    // PRUEBA 3: AÑO NUEVO EN BLANCO EN MÓDULO SST
    // -------------------------------------------------------------------------
    await runTest('Prueba 3: Año Nuevo SST 100% en Blanco (0 clonación)', async () => {
      const createYear = await reqJson('POST', `/api/tenants/${encodeURIComponent(TENANT_ID)}/sst/vigencias`, {
        year: BLANK_SST_YEAR,
        user_id: 'watchdog-bot'
      });
      assert.equal(createYear.ok, true, `POST /sst/vigencias falló (HTTP ${createYear.status}): ${JSON.stringify(createYear.json)}`);

      const checkYear = await reqJson('GET', `/api/tenants/${encodeURIComponent(TENANT_ID)}/sst/vigencias/${BLANK_SST_YEAR}`);
      assert.equal(checkYear.ok, true, `GET /sst/vigencias/${BLANK_SST_YEAR} falló (HTTP ${checkYear.status})`);
      assert.equal(checkYear.json.evaluations_count, 0, `Año nuevo clonó ${checkYear.json.evaluations_count} evaluaciones`);
      assert.equal(checkYear.json.evidences_count, 0, `Año nuevo clonó ${checkYear.json.evidences_count} evidencias`);
      assert.equal(checkYear.json.work_plan_count, 0, `Año nuevo clonó ${checkYear.json.work_plan_count} actividades PAT`);
      assert.equal(checkYear.json.budget_items_count, 0, `Año nuevo clonó ${checkYear.json.budget_items_count} rubros de presupuesto`);
      assert.equal(checkYear.json.atel_count, 0, `Año nuevo clonó ${checkYear.json.atel_count} registros ATEL`);

      return `year=${BLANK_SST_YEAR}, evals=0, evids=0, pat=0, budget=0, atel=0`;
    });
  } finally {
    await cleanup();
  }

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log('--------------------------------------------------------------------');
  console.log(`Resumen Watchdog: ${results.length - failed.length}/${results.length} pruebas PASS`);
  if (failed.length > 0) {
    console.error('🚨 FALLOS DE INTEGRIDAD DETECTADOS:', JSON.stringify(failed, null, 2));
    process.exit(1);
  }
  console.log('🟢 TODAS LAS PRUEBAS DE PERSISTENCIA Y VIGENCIA EN BLANCO PASARON.');
}

main().catch((err) => {
  console.error('🚨 Error fatal en Persistence Watchdog:', err);
  process.exit(1);
});
