// ============================================================================
// DR. SST · Minero Ambiental · Ficha y Etiqueta de Almacenamiento RESPEL (SGA)
// Decreto 1076 de 2015 (RESPEL) · Decreto 1496 de 2018 (SGA / GHS Colombia)
// ============================================================================

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(v, dec = 2) {
  const n = Number(v || 0);
  return Number.isFinite(n)
    ? n.toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })
    : '0,00';
}

function addOneYear(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—';
  const [y, m, d] = isoDate.split('-').map((x) => parseInt(x, 10));
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ----------------------------------------------------------------------------
// Pictogramas oficiales SGA (GHS) en SVG vectorial de alta nitidez para impresión
// ----------------------------------------------------------------------------
const SGA_PICTOGRAMS = {
  GHS02: {
    code: 'GHS02',
    label: 'Inflamable',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS02 Inflamable">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <path d="M51 22c1 8-4 13-8 18-4 5-7 9-6 16 1 5 5 9 10 10-3-3-4-7-2-11 2-4 6-6 6-11 3 3 5 7 5 11 0 5-2 8-5 11 7-1 13-7 13-15 0-8-5-14-8-18-3-4-4-7-5-11z" fill="#111827"/>
      <rect x="31" y="69" width="38" height="4.5" rx="1.5" fill="#111827"/>
    </svg>`
  },
  GHS05: {
    code: 'GHS05',
    label: 'Corrosivo',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS05 Corrosivo">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <g fill="#111827">
        <rect x="27" y="34" width="16" height="5" rx="2" transform="rotate(-28 27 34)"/>
        <rect x="58" y="27" width="16" height="5" rx="2" transform="rotate(28 58 27)"/>
        <circle cx="38" cy="46" r="2.3"/>
        <circle cx="62" cy="46" r="2.3"/>
        <path d="M25 58h20v6H25z"/>
        <path d="M35 55l-3 5h6z"/>
        <path d="M55 58h17c3 0 5 2 5 5s-2 4-5 4H57l-3-4 1-5z"/>
        <circle cx="62" cy="54" r="2"/>
      </g>
    </svg>`
  },
  GHS06: {
    code: 'GHS06',
    label: 'Toxicidad aguda',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS06 Toxicidad aguda">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <g fill="#111827">
        <path d="M50 25c-10 0-17 7-17 16 0 6 3 10 7 13v5h20v-5c4-3 7-7 7-13 0-9-7-16-17-16zm-6 18a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm12 0a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm-6 7l-2.5-5h5L50 50z"/>
        <path d="M31 61l38 11-1.5 4.2L29.5 65.2z"/>
        <path d="M69 61L31 72l1.5 4.2 38-11z"/>
      </g>
    </svg>`
  },
  GHS07: {
    code: 'GHS07',
    label: 'Peligro / Nocivo',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS07 Peligro / Nocivo">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <rect x="45.5" y="25" width="9" height="33" rx="4.5" fill="#111827"/>
      <circle cx="50" cy="69" r="5.5" fill="#111827"/>
    </svg>`
  },
  GHS08: {
    code: 'GHS08',
    label: 'Peligro para la salud',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS08 Peligro para la salud">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <circle cx="50" cy="31" r="7" fill="#111827"/>
      <path d="M35 72c0-14 5-29 15-29s15 15 15 29H35z" fill="#111827"/>
      <polygon points="50,43 52.5,50 59.5,47 54.5,53 60,58 52.5,56.5 50,64 47.5,56.5 40,58 45.5,53 40.5,47 47.5,50" fill="#FFFFFF"/>
    </svg>`
  },
  GHS09: {
    code: 'GHS09',
    label: 'Medio ambiente',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GHS09 Peligro para el medio ambiente">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <g fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M40 60V32"/>
        <path d="M40 43l-10-8M40 38l9-7M40 48l8-4M40 50l-9-3"/>
      </g>
      <path d="M27 62c6-3 14-3 22 0 7 3 15 3 23 0v8H27v-8z" fill="#111827" opacity="0.22"/>
      <path d="M48 64c5-5 14-5 19 0-5 5-14 5-19 0zm18 0l6-4v8l-6-4z" fill="#111827"/>
      <circle cx="53" cy="63" r="1.3" fill="#FFFFFF"/>
    </svg>`
  },
  BIO: {
    code: 'BIO',
    label: 'Riesgo biológico',
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Riesgo Biológico">
      <polygon points="50,4 96,50 50,96 4,50" fill="#FFFFFF" stroke="#DC2626" stroke-width="7"/>
      <g fill="none" stroke="#111827" stroke-width="4.5">
        <circle cx="50" cy="40" r="11"/>
        <circle cx="40.5" cy="56.5" r="11"/>
        <circle cx="59.5" cy="56.5" r="11"/>
      </g>
      <circle cx="50" cy="51" r="5" fill="#FFFFFF" stroke="#111827" stroke-width="3"/>
    </svg>`
  }
};

// ----------------------------------------------------------------------------
// Perfiles SGA por tipo de residuo (Decreto 1496 de 2018 · Decreto 1076 de 2015)
// ----------------------------------------------------------------------------
export function getRespelSgaProfile(wasteName = '', respelCode = '') {
  const n = String(wasteName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const c = String(respelCode || '').toUpperCase();

  if (n.includes('aceite') || c.startsWith('Y8')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS02', 'GHS08', 'GHS09'],
      cretip: 'Inflamable · Tóxico · Ecotóxico',
      hStatements: [
        'H226: Líquidos y vapores inflamables.',
        'H304: Puede ser mortal en caso de ingestión y penetración en las vías respiratorias.',
        'H411: Tóxico para los organismos acuáticos, con efectos nocivos duraderos.'
      ],
      pStatements: [
        'P210: Mantener alejado de fuentes de calor, chispas y llamas.',
        'P273: No dispersar en el medio ambiente ni verter a desagües.',
        'P280: Usar guantes de nitrilo y protección ocular. Entregar a gestor autorizado (P501).'
      ],
      containerNote: 'Almacenar en recipiente hermético con dique de contención secundario.'
    };
  }

  if (n.includes('biolog') || n.includes('biosanit') || c.startsWith('Y1')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['BIO', 'GHS06', 'GHS07'],
      cretip: 'Infeccioso / Riesgo Biológico',
      hStatements: [
        'Residuo con riesgo biológico / infeccioso (Decreto 780 de 2016 · Res. 1164).',
        'H315 / H332: Puede causar irritación cutánea o daño por inhalación de agentes patógenos.'
      ],
      pStatements: [
        'P280: Usar guantes, tapabocas y protección ocular al manipular.',
        'Empacar en bolsa roja rotulada y cerrada herméticamente; no compactar.',
        'P501: Entregar exclusivamente a gestor autorizado para desactivación/incineración.'
      ],
      containerNote: 'Bolsa roja calibre ≥ 1.6 mil o guardián rígido sellado.'
    };
  }

  if (n.includes('filtro') && (n.includes('acpm') || n.includes('combust') || n.includes('aceite'))) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS02', 'GHS08', 'GHS09'],
      cretip: 'Inflamable · Tóxico · Ecotóxico',
      hStatements: [
        'H226: Material impregnado con combustibles/lubricantes inflamables.',
        'H304: Peligro por aspiración de hidrocarburos.',
        'H411: Tóxico para la vida acuática con efectos duraderos.'
      ],
      pStatements: [
        'Escurrir previamente sobre bandeja colectora antes de embolsar.',
        'P210: Mantener alejado de chispas, llamas y fuentes de calor.',
        'P280 / P501: Manipular con guantes de nitrilo y disponer con gestor autorizado.'
      ],
      containerNote: 'Bolsa roja resistente o caneca cerrada con contención antiderrame.'
    };
  }

  if (n.includes('filtro de aire') || (n.includes('filtro') && n.includes('aire'))) {
    return {
      signalWord: 'ATENCIÓN',
      signalLevel: 'warning',
      pictograms: ['GHS07', 'GHS08', 'GHS09'],
      cretip: 'Nocivo · Material Particulado / HC · Ecotóxico',
      hStatements: [
        'H335: Puede irritar las vías respiratorias por material particulado y residuos de hidrocarburos.',
        'H373: Puede provocar daños en los órganos tras exposiciones prolongadas por inhalación.',
        'H412: Nocivo para los organismos acuáticos.'
      ],
      pStatements: [
        'P261: Evitar respirar el polvo o partículas al manipular; no sacudir.',
        'P280: Usar protección respiratoria para material particulado y guantes.',
        'P501: Almacenar en bolsa sellada y entregar a gestor autorizado.'
      ],
      containerNote: 'Bolsa roja sellada para evitar dispersión de material particulado.'
    };
  }

  if (n.includes('bater') || n.includes('pila') || c.includes('Y31') || c.includes('A1160')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS05', 'GHS08', 'GHS09'],
      cretip: 'Corrosivo · Tóxico (Plomo/Ácido) · Ecotóxico',
      hStatements: [
        'H314: Provoca quemaduras graves en la piel y lesiones oculares graves (electrolito ácido).',
        'H360 / H373: Contiene plomo; puede perjudicar la fertilidad y provocar daños en los órganos.',
        'H410: Muy tóxico para los organismos acuáticos, con efectos nocivos duraderos.'
      ],
      pStatements: [
        'P280: Usar guantes resistentes a ácidos y gafas de seguridad.',
        'Mantener en posición vertical sobre estiba impermeable; evitar cortocircuito en bornes.',
        'P501: Entregar a gestor autorizado o programa posconsumo.'
      ],
      containerNote: 'Ubicación vertical sobre estiba con bandeja antiderrame.'
    };
  }

  if (n.includes('pintura') || n.includes('tinta') || n.includes('solvente') || c.startsWith('Y12')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS02', 'GHS07', 'GHS08', 'GHS09'],
      cretip: 'Inflamable · Tóxico · Ecotóxico',
      hStatements: [
        'H225: Líquido y vapores muy inflamables.',
        'H315 / H319: Provoca irritación cutánea y ocular grave.',
        'H411: Tóxico para los organismos acuáticos.'
      ],
      pStatements: [
        'P210: Mantener alejado de calor, chispas y llamas abiertas.',
        'P233: Mantener el recipiente herméticamente cerrado en sitio ventilado.',
        'P280 / P501: Usar guantes y protección respiratoria; entregar a gestor autorizado.'
      ],
      containerNote: 'Recipiente metálico o plástico bien cerrado en zona ventilada.'
    };
  }

  if (n.includes('epp')) {
    return {
      signalWord: 'ATENCIÓN',
      signalLevel: 'warning',
      pictograms: ['GHS02', 'GHS07', 'GHS09'],
      cretip: 'Inflamable · Nocivo · Ecotóxico',
      hStatements: [
        'H315 / H317: Elementos de protección personal contaminados con hidrocarburos o sustancias peligrosas.',
        'H228: Sólido potencialmente inflamable si está impregnado con combustibles o grasas.',
        'H412: Nocivo para los organismos acuáticos.'
      ],
      pStatements: [
        'P210: Mantener alejado de fuentes de ignición.',
        'P280: Manipular con guantes al cerrar y trasladar la bolsa.',
        'P501: Almacenar en bolsa roja cerrada y entregar a gestor autorizado.'
      ],
      containerNote: 'Bolsa roja rotulada y sellada; no mezclar con residuos ordinarios.'
    };
  }

  if (n.includes('envase') || n.includes('embase') || n.includes('caneca') || c.includes('A4130')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS02', 'GHS07', 'GHS09'],
      cretip: 'Inflamable · Nocivo · Ecotóxico',
      hStatements: [
        'H226 / H315: Envases vacíos con trazas de lubricantes, combustibles o químicos peligrosos.',
        'H411: Tóxico para los organismos acuáticos si se libera al ambiente.'
      ],
      pStatements: [
        'P233: Mantener tapados o dentro de bolsa/contención para evitar goteos.',
        'P210: No perforar, cortar ni exponer a fuentes de calor.',
        'P501: Entregar a gestor autorizado; prohibida su reutilización doméstica.'
      ],
      containerNote: 'Envases tapados dentro de bolsa o caneca rotulada.'
    };
  }

  if (n.includes('tierra')) {
    return {
      signalWord: 'ATENCIÓN',
      signalLevel: 'warning',
      pictograms: ['GHS07', 'GHS08', 'GHS09'],
      cretip: 'Tóxico · Ecotóxico',
      hStatements: [
        'H315 / H336: Suelo contaminado con hidrocarburos; puede irritar la piel y causar somnolencia.',
        'H411: Tóxico para los organismos acuáticos, con efectos nocivos duraderos.'
      ],
      pStatements: [
        'P273: Evitar contacto con agua lluvia o escorrentías.',
        'P280: Usar guantes de nitrilo durante el envasado y pesaje.',
        'P501: Mantener en caneca o bolsa impermeable sellada hasta recolección.'
      ],
      containerNote: 'Caneca con tapa o bolsa impermeable de alta resistencia.'
    };
  }

  if (n.includes('material con hc') || n.includes('estopa') || n.includes('trapo') || n.includes('hidrocarb')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS02', 'GHS07', 'GHS09'],
      cretip: 'Inflamable · Nocivo · Ecotóxico',
      hStatements: [
        'H228: Sólido inflamable (material absorbente impregnado con hidrocarburos).',
        'H315: Provoca irritación cutánea.',
        'H411: Tóxico para los organismos acuáticos.'
      ],
      pStatements: [
        'P210: Mantener alejado de chispas, llamas y fuentes de calor.',
        'P280: Manipular con guantes de nitrilo.',
        'P501: Almacenar en bolsa roja sellada y entregar a gestor autorizado.'
      ],
      containerNote: 'Bolsa roja cerrada dentro de contenedor con tapa.'
    };
  }

  if (n.includes('raee') || n.includes('electric') || n.includes('electronic') || c.includes('A1180')) {
    return {
      signalWord: 'PELIGRO',
      signalLevel: 'danger',
      pictograms: ['GHS07', 'GHS08', 'GHS09'],
      cretip: 'Tóxico (Metales pesados) · Ecotóxico',
      hStatements: [
        'H373: Residuos de Aparatos Eléctricos y Electrónicos (RAEE); contienen metales pesados y componentes peligrosos.',
        'H411: Tóxico para los organismos acuáticos, con efectos nocivos duraderos si se liberan sustancias.'
      ],
      pStatements: [
        'No desarmar, golpear ni mezclar con residuos ordinarios (Ley 1672 de 2013).',
        'P280: Usar guantes de protección al manipular carcasas rotas o pantallas.',
        'P501: Almacenar en zona seca bajo techo y entregar a gestor autorizado o programa posconsumo RAEE.'
      ],
      containerNote: 'Almacenar bajo techo en estiba o contenedor seco, evitando golpes o ruptura de componentes.'
    };
  }

  if (n.includes('solido')) {
    return {
      signalWord: 'ATENCIÓN',
      signalLevel: 'warning',
      pictograms: ['GHS07', 'GHS09'],
      cretip: 'Nocivo · Ecotóxico',
      hStatements: [
        'H315 / H319: Residuos sólidos contaminados con sustancias peligrosas; puede irritar piel y ojos.',
        'H412: Nocivo para los organismos acuáticos, con efectos nocivos duraderos.'
      ],
      pStatements: [
        'P273: Evitar su liberación al medio ambiente.',
        'P280: Usar guantes de protección al manipular.',
        'P501: Mantener en bolsa sellada y entregar a gestor autorizado.'
      ],
      containerNote: 'Bolsa roja sellada y etiquetada en acopio temporal.'
    };
  }

  // Fallback inteligente para tipos personalizados creados por la empresa
  const pics = [];
  if (n.includes('acido') || n.includes('soda') || n.includes('corros') || c.includes('Y34') || c.includes('Y35')) pics.push('GHS05');
  if (n.includes('inflam') || n.includes('combust') || n.includes('acpm') || n.includes('gasol')) pics.push('GHS02');
  if (n.includes('luminaria') || n.includes('mercur') || n.includes('toxi') || c.includes('Y29')) pics.push('GHS06', 'GHS08');
  if (pics.length === 0) pics.push('GHS07');
  if (!pics.includes('GHS09')) pics.push('GHS09');

  return {
    signalWord: pics.includes('GHS05') || pics.includes('GHS06') || pics.includes('GHS02') ? 'PELIGRO' : 'ATENCIÓN',
    signalLevel: pics.includes('GHS05') || pics.includes('GHS06') || pics.includes('GHS02') ? 'danger' : 'warning',
    pictograms: pics,
    cretip: 'Residuo Peligroso (Decreto 1076 de 2015)',
    hStatements: [
      'Residuo peligroso clasificado bajo Sistema Globalmente Armonizado (Decreto 1496 de 2018).',
      'H412: Puede causar efectos nocivos para la salud o el medio ambiente si se maneja inadecuadamente.'
    ],
    pStatements: [
      'P273: Evitar su liberación al medio ambiente.',
      'P280: Usar elementos de protección personal adecuados al manipular.',
      'P501: Entregar exclusivamente a gestor ambiental autorizado.'
    ],
    containerNote: 'Empaque cerrado, rotulado y ubicado en cuarto temporal RESPEL.'
  };
}

// ----------------------------------------------------------------------------
// Render HTML de la Ficha / Etiqueta SGA (compartido entre vista previa e impresión)
// ----------------------------------------------------------------------------
function buildLabelHtml({ record, tenant, catalogItem, format, extra }) {
  const wasteName = record.waste_name || catalogItem?.waste_name || 'Residuo Peligroso';
  const respelCode = record.respel_code || catalogItem?.respel_code || 'Corriente RESPEL por definir';
  const profile = getRespelSgaProfile(wasteName, respelCode);
  const shortId = `RESPEL-${(record.storage_date || '').slice(0, 4) || new Date().getFullYear()}-${String(record.id || '').slice(-5).toUpperCase()}`;
  const maxStorageDate = addOneYear(record.storage_date);
  const isCompact = format === 'sticker';

  const pictosHtml = profile.pictograms
    .map((key) => {
      const p = SGA_PICTOGRAMS[key];
      if (!p) return '';
      return `
        <div class="sga-picto-item">
          <div class="sga-picto-svg">${p.svg}</div>
          <div class="sga-picto-caption">${escHtml(p.label)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="sga-sheet ${isCompact ? 'sga-sticker' : 'sga-card'}">
      <div class="sga-header">
        <div>
          <div class="sga-kicker">RESIDUO PELIGROSO · ETIQUETA DE ALMACENAMIENTO TEMPORAL</div>
          <div class="sga-norm">Sistema Globalmente Armonizado (SGA · Decreto 1496/2018) · Decreto 1076/2015</div>
        </div>
        <div class="sga-id-pill">${escHtml(shortId)}</div>
      </div>

      <div class="sga-company-bar">
        <div><strong>Generador:</strong> ${escHtml(tenant?.razonSocial || tenant?.nombre || 'Empresa')}</div>
        <div><strong>NIT:</strong> ${escHtml(tenant?.nit || '—')}</div>
        ${extra.area ? `<div><strong>Área:</strong> ${escHtml(extra.area)}</div>` : ''}
      </div>

      <div class="sga-main-grid">
        <div class="sga-left-col">
          <div class="sga-signal-row">
            <span class="sga-signal-badge ${profile.signalLevel === 'danger' ? 'is-danger' : 'is-warning'}">${escHtml(profile.signalWord)}</span>
            <span class="sga-cretip">${escHtml(profile.cretip)}</span>
          </div>

          <div class="sga-waste-title">${escHtml(wasteName)}</div>
          <div class="sga-waste-code"><strong>Corriente RESPEL:</strong> ${escHtml(respelCode)}</div>

          <div class="sga-pictos-wrap">
            ${pictosHtml}
          </div>
        </div>

        <div class="sga-right-col">
          <div class="sga-weight-box">
            <div class="sga-weight-label">PESO REGISTRADO</div>
            <div class="sga-weight-val">${fmtNum(record.weight_kg, 2)} <span>kg</span></div>
          </div>

          <div class="sga-meta-grid">
            <div class="sga-meta-cell">
              <div class="sga-meta-label">Cantidad</div>
              <div class="sga-meta-val">${fmtNum(record.quantity_generated, 2)} ${escHtml(record.quantity_unit || '')}</div>
            </div>
            <div class="sga-meta-cell">
              <div class="sga-meta-label">Volumen</div>
              <div class="sga-meta-val">${fmtNum(record.volume_m3, 3)} m³</div>
            </div>
            <div class="sga-meta-cell">
              <div class="sga-meta-label">Fecha envasado</div>
              <div class="sga-meta-val">${escHtml(record.storage_date || '—')}</div>
            </div>
            <div class="sga-meta-cell">
              <div class="sga-meta-label">Límite acopio (12m)</div>
              <div class="sga-meta-val">${escHtml(maxStorageDate)}</div>
            </div>
          </div>

          ${extra.bagNumber ? `<div class="sga-bag-tag"><strong>Bulto / Bolsa:</strong> ${escHtml(extra.bagNumber)}</div>` : ''}
        </div>
      </div>

      <div class="sga-hp-grid">
        <div class="sga-hp-box">
          <div class="sga-hp-title">Indicaciones de Peligro (Frases H)</div>
          <ul>${profile.hStatements.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ul>
        </div>
        <div class="sga-hp-box">
          <div class="sga-hp-title">Consejos de Prudencia (Frases P)</div>
          <ul>${profile.pStatements.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ul>
        </div>
      </div>

      <div class="sga-footer">
        <div><strong>Contención:</strong> ${escHtml(profile.containerNote)}${record.observations ? ` · <strong>Obs:</strong> ${escHtml(record.observations)}` : ''}</div>
        <div class="sga-sign-row">
          <div><strong>Responsable pesaje:</strong> ${escHtml(extra.responsible || '_________________________')}</div>
          <div><strong>Firma / Vo.Bo. Cuarto RESPEL:</strong> _______________________</div>
        </div>
      </div>
    </div>
  `;
}

function getLabelPrintStyles(format) {
  const isCompact = format === 'sticker';
  return `
    * { box-sizing: border-box; }
    .sga-sheet {
      background: #FFFFFF;
      color: #111827;
      border: 2px solid #111827;
      border-radius: 6px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      width: 100%;
      max-width: ${isCompact ? '560px' : '760px'};
      margin: 0 auto;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sga-header {
      background: #111827;
      color: #FFFFFF;
      padding: ${isCompact ? '8px 12px' : '10px 14px'};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .sga-kicker {
      font-size: ${isCompact ? '11px' : '12.5px'};
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .sga-norm {
      font-size: ${isCompact ? '9px' : '10px'};
      color: #D1D5DB;
      margin-top: 2px;
    }
    .sga-id-pill {
      background: #DC2626;
      color: #FFFFFF;
      font-size: ${isCompact ? '10px' : '11px'};
      font-weight: 800;
      padding: 4px 8px;
      border-radius: 4px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .sga-company-bar {
      background: #F3F4F6;
      border-bottom: 1.5px solid #111827;
      padding: 6px 12px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: ${isCompact ? '10.5px' : '11.5px'};
    }
    .sga-main-grid {
      display: grid;
      grid-template-columns: ${isCompact ? '1.25fr 0.95fr' : '1.35fr 0.95fr'};
      border-bottom: 1.5px solid #111827;
    }
    .sga-left-col {
      padding: ${isCompact ? '10px 12px' : '12px 14px'};
      border-right: 1.5px solid #111827;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .sga-right-col {
      padding: ${isCompact ? '10px' : '12px'};
      display: flex;
      flex-direction: column;
      gap: 8px;
      justify-content: space-between;
      background: #FAFAFA;
    }
    .sga-signal-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .sga-signal-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 3px;
      font-size: ${isCompact ? '11px' : '12px'};
      font-weight: 900;
      letter-spacing: 0.06em;
    }
    .sga-signal-badge.is-danger {
      background: #DC2626;
      color: #FFFFFF;
    }
    .sga-signal-badge.is-warning {
      background: #D97706;
      color: #FFFFFF;
    }
    .sga-cretip {
      font-size: ${isCompact ? '10px' : '11px'};
      font-weight: 700;
      color: #374151;
    }
    .sga-waste-title {
      font-size: ${isCompact ? '19px' : '22px'};
      font-weight: 900;
      line-height: 1.15;
      color: #111827;
      text-transform: uppercase;
    }
    .sga-waste-code {
      font-size: ${isCompact ? '10px' : '11px'};
      color: #374151;
      line-height: 1.3;
    }
    .sga-pictos-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: ${isCompact ? '8px' : '10px'};
      margin-top: 4px;
      align-items: flex-start;
    }
    .sga-picto-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: ${isCompact ? '64px' : '74px'};
      text-align: center;
    }
    .sga-picto-svg {
      width: ${isCompact ? '58px' : '68px'};
      height: ${isCompact ? '58px' : '68px'};
    }
    .sga-picto-svg svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .sga-picto-caption {
      font-size: ${isCompact ? '8.5px' : '9.5px'};
      font-weight: 700;
      color: #111827;
      line-height: 1.15;
      margin-top: 2px;
    }
    .sga-weight-box {
      background: #111827;
      color: #FFFFFF;
      border-radius: 5px;
      padding: ${isCompact ? '7px 10px' : '9px 12px'};
      text-align: center;
    }
    .sga-weight-label {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #FDE68A;
    }
    .sga-weight-val {
      font-size: ${isCompact ? '24px' : '28px'};
      font-weight: 900;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
    }
    .sga-weight-val span {
      font-size: 14px;
      font-weight: 700;
    }
    .sga-meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .sga-meta-cell {
      background: #FFFFFF;
      border: 1px solid #D1D5DB;
      border-radius: 4px;
      padding: 4px 6px;
    }
    .sga-meta-label {
      font-size: 8.5px;
      text-transform: uppercase;
      font-weight: 700;
      color: #6B7280;
    }
    .sga-meta-val {
      font-size: ${isCompact ? '10.5px' : '11.5px'};
      font-weight: 800;
      color: #111827;
      font-variant-numeric: tabular-nums;
    }
    .sga-bag-tag {
      background: #FEF3C7;
      border: 1px solid #F59E0B;
      color: #92400E;
      border-radius: 4px;
      padding: 4px 8px;
      font-size: 10.5px;
      text-align: center;
    }
    .sga-hp-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border-bottom: 1.5px solid #111827;
    }
    .sga-hp-box {
      padding: ${isCompact ? '6px 10px' : '8px 12px'};
      font-size: ${isCompact ? '9px' : '10px'};
      line-height: 1.3;
    }
    .sga-hp-box:first-child {
      border-right: 1px solid #D1D5DB;
    }
    .sga-hp-title {
      font-weight: 800;
      text-transform: uppercase;
      font-size: ${isCompact ? '8.5px' : '9.5px'};
      margin-bottom: 3px;
      color: #991B1B;
    }
    .sga-hp-box:last-child .sga-hp-title {
      color: #0F766E;
    }
    .sga-hp-box ul {
      margin: 0;
      padding-left: 14px;
    }
    .sga-hp-box li {
      margin-bottom: 2px;
    }
    .sga-footer {
      background: #F9FAFB;
      padding: ${isCompact ? '6px 10px' : '8px 12px'};
      font-size: ${isCompact ? '9.5px' : '10.5px'};
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .sga-sign-row {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding-top: 4px;
      border-top: 1px dashed #9CA3AF;
    }
  `;
}

// ----------------------------------------------------------------------------
// Modal de Vista Previa + Impresión directa para pegar en bolsa / cuarto RESPEL
// ----------------------------------------------------------------------------
export function openRespelSgaLabelModal({ record, tenant, catalogItem = null }) {
  const existing = document.getElementById('ma-sga-label-modal');
  if (existing) existing.remove();

  let currentFormat = 'sticker'; // 'sticker' (15x10 cm) | 'card' (Media carta)
  const extra = {
    area: '',
    bagNumber: '',
    responsible: ''
  };

  // Intentar prellenar responsable con el usuario autenticado
  try {
    const rawUser = sessionStorage.getItem('drpyme_user') || localStorage.getItem('drpyme_user');
    if (rawUser) {
      const u = JSON.parse(rawUser);
      if (u?.nombre || u?.name) extra.responsible = u.nombre || u.name;
    }
  } catch { /* ignore */ }

  const backdrop = document.createElement('div');
  backdrop.id = 'ma-sga-label-modal';
  backdrop.style.cssText = 'position:fixed; inset:0; z-index:9999; background:rgba(15,23,42,0.62); display:flex; align-items:center; justify-content:center; padding:1rem; overflow-y:auto;';

  backdrop.innerHTML = `
    <div style="background:var(--card, #fff); color:var(--foreground, #111827); border:1px solid var(--border, #e5e7eb); border-radius:0.75rem; width:100%; max-width:860px; max-height:94vh; display:flex; flex-direction:column; box-shadow:0 24px 60px rgba(0,0,0,0.28); overflow:hidden;">
      <div style="padding:0.875rem 1.25rem; border-bottom:1px solid var(--border, #e5e7eb); display:flex; align-items:center; justify-content:space-between; gap:1rem;">
        <div>
          <div style="font-size:1rem; font-weight:700;">Ficha y Etiqueta de Almacenamiento RESPEL (SGA)</div>
          <div style="font-size:0.75rem; color:var(--muted-foreground, #6b7280);">Lista para imprimir y pegar en bolsa o recipiente en cuarto de almacenamiento temporal</div>
        </div>
        <button type="button" id="sga-close-x" aria-label="Cerrar" style="border:none; background:transparent; font-size:1.25rem; cursor:pointer; color:var(--muted-foreground, #6b7280); padding:0.25rem 0.5rem;">✕</button>
      </div>

      <div style="padding:0.75rem 1.25rem; background:var(--background, #f8fafc); border-bottom:1px solid var(--border, #e5e7eb); display:flex; flex-wrap:wrap; gap:0.75rem; align-items:flex-end;">
        <div style="display:flex; flex-direction:column; gap:0.25rem; min-width:170px;">
          <label for="sga-format" style="font-size:0.7rem; font-weight:700; color:var(--muted-foreground, #6b7280); text-transform:uppercase;">Formato de impresión</label>
          <select id="sga-format" style="height:2rem; padding:0 0.5rem; border:1px solid var(--border, #d1d5db); border-radius:0.375rem; background:var(--card, #fff); font-size:0.8125rem;">
            <option value="sticker" selected>Etiqueta para bolsa (15 × 10 cm)</option>
            <option value="card">Ficha cuarto RESPEL (Media carta)</option>
          </select>
        </div>
        <div style="display:flex; flex-direction:column; gap:0.25rem; flex:1; min-width:140px;">
          <label for="sga-area" style="font-size:0.7rem; font-weight:700; color:var(--muted-foreground, #6b7280); text-transform:uppercase;">Área generadora (opcional)</label>
          <input id="sga-area" type="text" placeholder="Ej. Taller / Mina / Planta" style="height:2rem; padding:0 0.5rem; border:1px solid var(--border, #d1d5db); border-radius:0.375rem; background:var(--card, #fff); font-size:0.8125rem;">
        </div>
        <div style="display:flex; flex-direction:column; gap:0.25rem; min-width:120px;">
          <label for="sga-bag" style="font-size:0.7rem; font-weight:700; color:var(--muted-foreground, #6b7280); text-transform:uppercase;">No. Bolsa / Bulto</label>
          <input id="sga-bag" type="text" placeholder="Ej. Bolsa 1 de 2" style="height:2rem; padding:0 0.5rem; border:1px solid var(--border, #d1d5db); border-radius:0.375rem; background:var(--card, #fff); font-size:0.8125rem;">
        </div>
        <div style="display:flex; flex-direction:column; gap:0.25rem; flex:1; min-width:150px;">
          <label for="sga-resp" style="font-size:0.7rem; font-weight:700; color:var(--muted-foreground, #6b7280); text-transform:uppercase;">Responsable pesaje</label>
          <input id="sga-resp" type="text" value="${escHtml(extra.responsible)}" placeholder="Nombre de quien pesa" style="height:2rem; padding:0 0.5rem; border:1px solid var(--border, #d1d5db); border-radius:0.375rem; background:var(--card, #fff); font-size:0.8125rem;">
        </div>
      </div>

      <div id="sga-preview-area" style="padding:1.25rem; overflow-y:auto; flex:1; background:#E5E7EB;">
        <style id="sga-preview-style"></style>
        <div id="sga-preview-inner"></div>
      </div>

      <div style="padding:0.875rem 1.25rem; border-top:1px solid var(--border, #e5e7eb); display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
        <div style="font-size:0.75rem; color:var(--muted-foreground, #6b7280);">
          Sugerencia: en el diálogo de impresión activa <strong>"Gráficos en segundo plano"</strong> para imprimir los rombos SGA en rojo.
        </div>
        <div style="display:flex; gap:0.5rem;">
          <button type="button" id="sga-close-btn" class="ma-btn-secondary">Cerrar</button>
          <button type="button" id="sga-print-btn" class="ma-btn-primary">Imprimir / Guardar PDF</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const previewStyle = backdrop.querySelector('#sga-preview-style');
  const previewInner = backdrop.querySelector('#sga-preview-inner');

  const renderPreview = () => {
    previewStyle.textContent = getLabelPrintStyles(currentFormat);
    previewInner.innerHTML = buildLabelHtml({ record, tenant, catalogItem, format: currentFormat, extra });
  };

  renderPreview();

  const closeModal = () => backdrop.remove();
  backdrop.querySelector('#sga-close-x').addEventListener('click', closeModal);
  backdrop.querySelector('#sga-close-btn').addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });

  backdrop.querySelector('#sga-format').addEventListener('change', (e) => {
    currentFormat = e.target.value;
    renderPreview();
  });
  backdrop.querySelector('#sga-area').addEventListener('input', (e) => {
    extra.area = e.target.value.trim();
    renderPreview();
  });
  backdrop.querySelector('#sga-bag').addEventListener('input', (e) => {
    extra.bagNumber = e.target.value.trim();
    renderPreview();
  });
  backdrop.querySelector('#sga-resp').addEventListener('input', (e) => {
    extra.responsible = e.target.value.trim();
    renderPreview();
  });

  backdrop.querySelector('#sga-print-btn').addEventListener('click', () => {
    const htmlBody = buildLabelHtml({ record, tenant, catalogItem, format: currentFormat, extra });
    const pageRule = currentFormat === 'sticker'
      ? '@page { size: 150mm 105mm; margin: 4mm; }'
      : '@page { size: letter portrait; margin: 10mm; }';
    const docTitle = `Etiqueta_SGA_RESPEL_${(record.waste_name || 'Residuo').replace(/[^a-zA-Z0-9_-]+/g, '_')}_${record.storage_date || ''}`;

    const win = window.open('', '_blank', 'width=860,height=680');
    if (!win) {
      alert('Permite las ventanas emergentes para imprimir o guardar el PDF de la etiqueta SGA.');
      return;
    }
    win.document.write(`<!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>${escHtml(docTitle)}</title>
        <style>
          ${pageRule}
          body { margin: 0; padding: 8px; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          ${getLabelPrintStyles(currentFormat)}
          @media print {
            body { padding: 0; }
            .sga-sheet { max-width: 100%; border-width: 2px; }
          }
        </style>
      </head>
      <body>
        ${htmlBody}
        <script>
          window.addEventListener('load', function() {
            setTimeout(function() { window.print(); }, 180);
          });
        </script>
      </body>
      </html>`);
    win.document.close();
  });
}
