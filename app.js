/**
 * SYMPHONY – AI Supply Chain Control Tower
 * app.js  |  Navigation, interactions, AI Copilot, Scenario simulation
 */

// ─── PAGE NAVIGATION ─────────────────────────────────────────────────
const PAGE_TITLES = {
  problem:              'Problem Statement & Summary',
  'evidence-plan':      'Data Evidence & Verification Plan',
  'agent-architecture': 'Agent Roles & Architecture Design',
  executive:            'Executive Overview',
  demand:               'Demand Forecasting',
  inventory:            'Inventory & Procurement',
  logistics:            'Logistics & Suppliers',
  risk:                 'Risk & Scenarios',
  agents:               'Agentic AI Control Tower',
  recommendations:      'AI Recommendations',
  evaluation:           'Evaluation & Monitoring',
  copilot:              'AI Copilot'
};

let currentPage = 'executive';
let chartsInitialized = {};
let dashboardData = null;

async function apiRequest(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!response.ok) {
    let message = `API request failed (${response.status})`;
    try {
      const detail = await response.json();
      if (detail.detail) message = detail.detail;
    } catch (error) {
      // Keep the HTTP status as the useful error when the response isn't JSON.
    }
    throw new Error(message);
  }
  return response.json();
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function setBackendStatus(ready, message = '') {
  const status = document.getElementById('backendStatus');
  const banner = document.getElementById('backendUnavailable');
  if (status) {
    status.textContent = ready ? 'Backend connected · dataset model ready' : `Backend unavailable${message ? ` · ${message}` : ''}`;
    status.classList.toggle('text-green', ready);
    status.classList.toggle('text-amber', !ready);
  }
  document.body.classList.toggle('backend-unavailable', !ready);
  if (banner) {
    banner.hidden = ready;
    if (!ready) banner.textContent = `Dataset backend is unavailable. Start it with start_dashboard.bat, then reload this page.${message ? ` Details: ${message}` : ''}`;
  }
}

async function refreshDashboard() {
  try {
    dashboardData = await apiRequest('/dashboard');
    AGENT_LOG.splice(0, AGENT_LOG.length, ...dashboardData.logs);
    CONFLICTS.splice(0, CONFLICTS.length, ...dashboardData.conflicts);
    RECOMMENDATIONS.splice(0, RECOMMENDATIONS.length, ...dashboardData.recommendations);
    setBackendStatus(true);
    updateDashboardWidgets(dashboardData);
    if (chartsInitialized['demand']) refreshDemandCharts();
    if (currentPage === 'agents') initAgentPage();
    if (currentPage === 'recommendations') renderRecommendations();
  } catch (error) {
    setBackendStatus(false, error.message);
    showToast(`Backend connection failed: ${error.message}`, 'amber');
    throw error;
  }
}

function updateDashboardWidgets(data) {
  const metrics = data.metrics;
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  setText('kpi-total-units', Math.round(metrics.actual_units).toLocaleString());
  setText('kpi-forecast-accuracy', `${Math.max(0, 100 - metrics.wape).toFixed(1)}%`);
  setText('kpi-inventory-cost', `$${(metrics.inventory_cost / 1e6).toFixed(2)}M`);
  setText('kpi-service-level', `${(100 - metrics.observed_stockout_rate).toFixed(1)}%`);
  setText('kpi-otif-value', `${(data.suppliers.reduce((total, supplier) => total + supplier.otif, 0) / Math.max(data.suppliers.length, 1) * 100).toFixed(1)}%`);
  setText('kpi-accuracy-detail', `Holdout WAPE ${metrics.wape.toFixed(2)}% · ${metrics.validation_rows.toLocaleString()} rows`);
  setText('kpi-service-detail', `${metrics.stockout_units.toLocaleString()} stockout flags in source data`);
  setText('kpi-data-scope', `${data.dataset.date_start}–${data.dataset.date_end} · ${data.dataset.sku_count} SKUs · ${data.dataset.store_count} stores · ${data.dataset.rows.toLocaleString()} records`);
  setText('eval-mape', `${metrics.wape.toFixed(2)}% WAPE`);
  setText('eval-wape', `${metrics.seasonal_naive_wape.toFixed(2)}%`);
  setText('eval-bias', `${(metrics.mae).toFixed(2)} MAE`);
  setText('eval-quality', `${metrics.validation_rows.toLocaleString()}`);
  setText('eval-quality-detail', `Holdout ${metrics.validated_from}–${metrics.validated_to}`);
  setText('copilot-total-units', Math.round(metrics.actual_units).toLocaleString());
  setText('copilot-forecast-accuracy', `${Math.max(0, 100 - metrics.wape).toFixed(1)}%`);
  setText('copilot-wape', `${metrics.wape.toFixed(2)}%`);
  setText('copilot-inventory-cost', `$${(metrics.inventory_cost / 1e6).toFixed(2)}M`);
  setText('copilot-service-level', `${(100 - metrics.observed_stockout_rate).toFixed(1)}%`);
  setText('copilot-pending-recs', String(data.recommendations.filter(rec => rec.status === 'pending').length));
  document.querySelectorAll('[data-agent-name]').forEach(element => {
    const isActive = data.agents.some(agent => agent.name === element.dataset.agentName);
    element.textContent = isActive ? 'Active' : 'Offline';
  });

  if (CHARTS.execDemand && data.categories.length) {
    CHARTS.execDemand.data.labels = data.categories.map(item => item.category);
    CHARTS.execDemand.data.datasets[0].data = data.categories.map(item => item.actual);
    CHARTS.execDemand.data.datasets[1].data = data.categories.map(item => item.forecast);
    CHARTS.execDemand.update();
  }
  if (CHARTS.evWape && data.categories.length) {
    CHARTS.evWape.data.labels = data.categories.map(item => item.category);
    CHARTS.evWape.data.datasets[0].data = data.categories.map(item => item.wape);
    CHARTS.evWape.options.scales.y.min = 0;
    CHARTS.evWape.update();
  }
  if (CHARTS.logOtif && data.suppliers.length) {
    CHARTS.logOtif.data.labels = data.suppliers.map(item => item.supplier_name);
    CHARTS.logOtif.data.datasets[0].data = data.suppliers.map(item => item.otif * 100);
    CHARTS.logOtif.update();
  }
  if (CHARTS.logLt && data.suppliers.length) {
    CHARTS.logLt.data.labels = data.suppliers.map(item => item.supplier_name);
    CHARTS.logLt.data.datasets[0].data = data.suppliers.map(item => item.lead_time);
    CHARTS.logLt.data.datasets[1].data = data.suppliers.map(item => item.lead_time_std);
    CHARTS.logLt.update();
  }
  if (CHARTS.logScatter && data.suppliers.length) {
    CHARTS.logScatter.data.datasets[0].data = data.suppliers.map(item => ({
      x: item.lead_time,
      y: item.fill_rate * 100
    }));
    CHARTS.logScatter.options.plugins.tooltip.callbacks.label = context => {
      const supplier = data.suppliers[context.dataIndex];
      return ` ${supplier.supplier_name}: LT=${supplier.lead_time.toFixed(1)}d · Fill=${(supplier.fill_rate * 100).toFixed(1)}%`;
    };
    CHARTS.logScatter.update();
  }
  if (CHARTS.riskSo && data.category_risk.length) {
    CHARTS.riskSo.data.labels = data.category_risk.map(item => item.category);
    CHARTS.riskSo.data.datasets[0].data = data.category_risk.map(item => item.stockout_rate * 100);
    CHARTS.riskSo.data.datasets[0].label = 'Observed stockout rate %';
    CHARTS.riskSo.options.scales.y.min = 0;
    CHARTS.riskSo.update();
  }
  if (CHARTS.riskConc && data.suppliers.length) {
    CHARTS.riskConc.data.labels = data.suppliers.map(item => `${item.supplier_name} · cost`);
    CHARTS.riskConc.data.datasets[0].data = data.suppliers.map(item => item.inventory_cost);
    CHARTS.riskConc.update();
  }
  if (CHARTS.recScatter) {
    const actions = ['ORDER', 'HOLD', 'REDUCE'];
    CHARTS.recScatter.data.datasets.forEach((dataset, index) => {
      dataset.data = data.recommendations
        .filter(rec => rec.action === actions[index])
        .map(rec => ({ x: rec.confidence * 100, y: rec.totalCost }));
    });
    CHARTS.recScatter.update();
  }
}

async function runAgentCycle() {
  const button = document.getElementById('run-agent-cycle');
  if (button) button.disabled = true;
  try {
    await apiRequest('/cycle', { method: 'POST' });
    await refreshDashboard();
    showToast('Agent cycle completed using the retail dataset.', 'green');
  } catch (error) {
    if (button) button.disabled = false;
    showToast(`Agent cycle failed: ${error.message}`, 'amber');
    return;
  }
  if (button) button.disabled = false;
}

function navigateTo(page) {
  // Update nav items
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.page === page);
  });

  // Update pages
  document.querySelectorAll('.page').forEach(el => {
    el.classList.toggle('active', el.id === `page-${page}`);
  });

  // Update breadcrumb
  const bc = document.getElementById('breadcrumbCurrent');
  if (bc) bc.textContent = PAGE_TITLES[page] || page;

  currentPage = page;

  // Lazy init charts
  if (!chartsInitialized[page]) {
    chartsInitialized[page] = true;
    setTimeout(() => initPageCharts(page), 80);
  }
}

function initPageCharts(page) {
  switch(page) {
    case 'demand':
      initDemandCharts();
      refreshDemandCharts();
      break;
    case 'inventory':       initInventoryCharts(); break;
    case 'logistics':       initLogisticsCharts(); break;
    case 'risk':            initRiskCharts(); break;
    case 'agents':          initAgentPage(); break;
    case 'recommendations': initRecommendations(); break;
    case 'evaluation':      initEvalCharts(); break;
    case 'copilot':         /* no charts */ break;
  }
  if (dashboardData) updateDashboardWidgets(dashboardData);
}

let demandRequestSeq = 0;

function initDemandControls() {
  ['df-cat', 'df-gran', 'df-method'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => {
        refreshDemandCharts();
      });
    }
  });
}

async function refreshDemandCharts() {
  if (!CHARTS.dfMain) return;
  const catSel = document.getElementById('df-cat');
  const granSel = document.getElementById('df-gran');
  const methodSel = document.getElementById('df-method');
  const category = catSel ? catSel.value : 'all';
  const granularity = granSel ? granSel.value : 'weekly';
  const method = methodSel ? methodSel.value : 'all';

  const requestId = ++demandRequestSeq;
  try {
    const params = new URLSearchParams({ category, granularity, method });
    const payload = await apiRequest(`/demand-forecast?${params.toString()}`);
    if (requestId !== demandRequestSeq) return;

    const labels = payload.series.map(item => item.label);
    const pointR = granularity === 'daily' ? 2 : granularity === 'monthly' ? 5 : 3;

    CHARTS.dfMain.data.labels = labels;
    CHARTS.dfMain.data.datasets = [
      {
        label: 'P90 Bound',
        data: payload.series.map(item => item.p90),
        borderColor: 'transparent',
        backgroundColor: alpha(COLORS.purple, 0.14),
        fill: '+1',
        pointRadius: 0,
        tension: 0.35,
        borderWidth: 0
      },
      {
        label: 'P10 Bound',
        data: payload.series.map(item => item.p10),
        borderColor: 'transparent',
        backgroundColor: alpha(COLORS.purple, 0.14),
        fill: false,
        pointRadius: 0,
        tension: 0.35,
        borderWidth: 0
      },
      {
        label: 'Forecast P50',
        data: payload.series.map(item => item.forecast),
        borderColor: COLORS.purple,
        backgroundColor: 'transparent',
        borderWidth: 2.5,
        borderDash: [5, 3],
        pointRadius: pointR,
        pointBackgroundColor: COLORS.purple,
        tension: 0.35
      },
      {
        label: 'Actual Demand',
        data: payload.series.map(item => item.actual),
        borderColor: COLORS.blue,
        backgroundColor: alpha(COLORS.blue, 0.08),
        borderWidth: 2.5,
        pointRadius: pointR + 1,
        pointBackgroundColor: COLORS.blue,
        fill: true,
        tension: 0.35
      }
    ];
    CHARTS.dfMain.update();

    const granLabel = granSel ? granSel.options[granSel.selectedIndex].text : granularity;
    const catLabel = catSel ? catSel.options[catSel.selectedIndex].text : category;
    const methodLabel = methodSel ? methodSel.options[methodSel.selectedIndex].text : method;

    const mainSub = document.getElementById('df-main-sub');
    if (mainSub) {
      mainSub.textContent = `${granLabel} aggregated · ${catLabel} · ${methodLabel} · WAPE ${payload.summary.wape_pct.toFixed(2)}% (±${payload.summary.band_pct.toFixed(1)}% P10–P90) · ${payload.summary.rows.toLocaleString()} records`;
    }

    if (CHARTS.dfStacked) {
      const catColors = [COLORS.blue, COLORS.purple, COLORS.teal, COLORS.amber, COLORS.rose, COLORS.green];
      const allCatOrder = [
        'Apparel & accessories',
        'Beauty',
        'Food & beverage',
        'Hardlines',
        'Home furnishings & décor',
        'Household essentials'
      ];
      CHARTS.dfStacked.data.labels = labels;
      CHARTS.dfStacked.data.datasets = payload.stacked_categories.map((entry, idx) => {
        const colorIdx = allCatOrder.indexOf(entry.category);
        const color = catColors[(colorIdx >= 0 ? colorIdx : idx) % catColors.length];
        return {
          label: entry.category,
          data: entry.values,
          backgroundColor: alpha(color, 0.7),
          borderColor: color,
          borderWidth: 1,
          fill: true,
          tension: 0.3
        };
      });
      CHARTS.dfStacked.update();
    }

    const stackedTitle = document.getElementById('df-stacked-title');
    if (stackedTitle) {
      stackedTitle.textContent = `${granLabel} Demand by Category (Stacked)`;
    }
    const stackedSub = document.getElementById('df-stacked-sub');
    if (stackedSub) {
      stackedSub.textContent = `${catLabel} · ${methodLabel} · ${payload.summary.model_source}`;
    }

    if (CHARTS.dfApe && payload.ape_distribution) {
      CHARTS.dfApe.data.labels = payload.ape_distribution.labels;
      CHARTS.dfApe.data.datasets[0].data = payload.ape_distribution.counts;
      CHARTS.dfApe.update();
    }
    const apeSub = document.getElementById('df-ape-sub');
    if (apeSub) {
      apeSub.textContent = `Absolute percentage error spread · ${catLabel} · ${methodLabel}`;
    }

    if (CHARTS.dfMethods && payload.method_share.length) {
      const palette = [COLORS.blue, COLORS.purple, COLORS.teal, COLORS.amber];
      CHARTS.dfMethods.data.labels = payload.method_share.map(item => item.label);
      CHARTS.dfMethods.data.datasets[0].data = payload.method_share.map(item => item.count);
      CHARTS.dfMethods.data.datasets[0].backgroundColor = payload.method_share.map((item, idx) => {
        const c = palette[idx % palette.length];
        return method === 'all' || item.method === method ? alpha(c, 0.85) : alpha(c, 0.22);
      });
      CHARTS.dfMethods.data.datasets[0].borderColor = payload.method_share.map((_, idx) => palette[idx % palette.length]);
      CHARTS.dfMethods.update();
    }
    const methodsSub = document.getElementById('df-methods-sub');
    if (methodsSub) {
      const totalMethodRows = payload.method_share.reduce((sum, item) => sum + item.count, 0);
      methodsSub.textContent = `Distribution across ${totalMethodRows.toLocaleString()} SKU-store-day rows · ${catLabel}`;
    }

    const tbody = document.getElementById('body-demand-detail');
    if (tbody) {
      tbody.innerHTML = payload.category_table.map(c => {
        const biasSign = c.bias_pct > 0 ? '+' : '';
        const biasClass = Math.abs(c.bias_pct) < 1 ? 'delta-pos' : 'delta-neutral';
        const statusBadge = c.wape_pct <= 12
          ? '<span class="badge badge-ok">✓ On Track</span>'
          : '<span class="badge badge-medium">Monitor</span>';
        return `<tr>
          <td><strong>${escapeHTML(c.category)}</strong></td>
          <td class="mono">${fmt(Math.round(c.actual))}</td>
          <td class="mono">${fmt(Math.round(c.forecast))}</td>
          <td class="${biasClass} mono">${biasSign}${c.bias_pct.toFixed(3)}%</td>
          <td class="mono">${c.wape_pct.toFixed(2)}%</td>
          <td class="mono">${c.turnover.toFixed(2)}×</td>
          <td class="mono">${fmtMoney(c.inv_cost)}</td>
          <td class="mono">${c.stockout_pct.toFixed(1)}%</td>
          <td>${statusBadge}</td>
        </tr>`;
      }).join('');
    }
    const detailSub = document.getElementById('df-detail-sub');
    if (detailSub) {
      detailSub.textContent = `Actual vs forecast · WAPE · Turnover · ${catLabel} · ${methodLabel} · Source: ${payload.summary.model_source}`;
    }
  } catch (error) {
    showToast(`Failed to update demand forecast: ${error.message}`, 'amber');
  }
}

// ─── RECOMMENDATIONS PAGE ─────────────────────────────────────────────
function initRecommendations() {
  renderRecommendations();
  initRecChart();
}

let recFilter = 'all';
let recSearchQuery = '';

function renderRecommendations() {
  const grid = document.getElementById('recGrid');
  if (!grid) return;

  const q = recSearchQuery.trim().toLowerCase();
  const filtered = RECOMMENDATIONS.filter(r => {
    if (recFilter === 'pending' && r.status !== 'pending') return false;
    if (recFilter === 'approved' && r.status !== 'approved') return false;
    if (recFilter === 'rejected' && r.status !== 'rejected') return false;
    if ((recFilter === 'ORDER' || recFilter === 'HOLD') && r.action !== recFilter) return false;
    if (q) {
      const haystack = `${r.sku} ${r.skuName} ${r.category} ${r.supplier} ${r.store || ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="ps-results-empty" style="grid-column:1/-1;">No recommendations match the current filter.</div>';
    return;
  }

  grid.innerHTML = filtered.map(r => {
    const actionClass = r.action === 'ORDER' ? 'rec-order-card' : r.action === 'HOLD' ? 'rec-hold-card' : 'rec-reduce-card';
    const badgeClass  = r.action === 'ORDER' ? 'rec-order-b' : r.action === 'HOLD' ? 'rec-hold-b' : 'rec-reduce-b';
    const urgCls = r.urgency === 'High' ? 'badge-high' : r.urgency === 'Medium' ? 'badge-medium' : 'badge-low';

    const actionsHtml = r.status === 'approved' ?
      `<div class="rec-actions"><div class="rec-approved-state" style="flex:1;">✓ Approved · recorded locally</div><button class="ps-btn-sm" onclick="resetRec('${r.id}')">Undo</button></div>` :
      r.status === 'rejected' ?
      `<div class="rec-actions"><div class="rec-rejected-state" style="flex:1;">✕ Rejected · decision recorded</div><button class="ps-btn-sm" onclick="resetRec('${r.id}')">Undo</button></div>` :
      `<div class="rec-actions">
        <button class="rec-btn-approve" onclick="approveRec('${r.id}')">✓ Approve</button>
        <button class="rec-btn-reject" onclick="rejectRec('${r.id}')">✕ Reject</button>
      </div>`;

    const confidencePct = Math.round(r.confidence * 100);
    const confColor = confidencePct >= 90 ? 'prog-green' : confidencePct >= 80 ? 'prog-blue' : 'prog-amber';

    return `<div class="rec-card ${actionClass}" id="rec-card-${r.id}">
      <div class="rec-card-hdr">
        <div>
          <span class="rec-action-badge ${badgeClass}">${r.action}</span>
        </div>
        <span class="badge ${urgCls}">${r.urgency} Priority</span>
      </div>
      <div class="rec-card-title">${escapeHTML(r.skuName)} – ${escapeHTML(r.sku)}</div>
      <div class="rec-card-sub">${escapeHTML(r.category)} · ${escapeHTML(r.supplier)}${r.store ? ` · ${escapeHTML(r.store)}` : ''}${r.qty > 0 ? ` · Qty: ${r.qty} units` : r.qty < 0 ? ` · Return: ${Math.abs(r.qty)} units` : ''}</div>
      <div class="rec-rationale">${escapeHTML(r.rationale)}</div>
      <div class="rec-impact-row">
        ${r.impact.map(imp => `<span class="rec-impact-chip">${escapeHTML(imp)}</span>`).join('')}
      </div>
      <div style="margin-bottom:10px;">
        <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--text-muted); margin-bottom:4px;">
          <span>AI Confidence</span><span class="${confidencePct>=90?'text-green':confidencePct>=80?'text-blue':'text-amber'}">${confidencePct}%</span>
        </div>
        <div class="prog-bar-wrap">
          <div class="prog-bar ${confColor}" style="width:${confidencePct}%"></div>
        </div>
      </div>
      ${actionsHtml}
    </div>`;
  }).join('');

  updateRecCounts();
}

async function approveRec(id) {
  const rec = RECOMMENDATIONS.find(r => r.id === id);
  if (!rec) return;
  try {
    await apiRequest(`/recommendations/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'approved' })
    });
    rec.status = 'approved';
    renderRecommendations();
    showToast(`✓ ${rec.action} recommendation for ${rec.sku} approved and recorded.`, 'green');
  } catch (error) {
    showToast(`Approval failed: ${error.message}`, 'amber');
  }
}

async function resetRec(id) {
  const rec = RECOMMENDATIONS.find(r => r.id === id);
  if (!rec) return;
  try {
    await apiRequest(`/recommendations/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'pending' }),
    });
    rec.status = 'pending';
    renderRecommendations();
    updateRecCounters();
  } catch (err) {
    console.error(err);
  }
}

async function rejectRec(id) {
  const rec = RECOMMENDATIONS.find(r => r.id === id);
  if (!rec) return;
  try {
    await apiRequest(`/recommendations/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'rejected' })
    });
    rec.status = 'rejected';
    renderRecommendations();
    showToast(`Recommendation for ${rec.sku} rejected and recorded.`, 'amber');
  } catch (error) {
    showToast(`Rejection failed: ${error.message}`, 'amber');
  }
}

function updateRecCounts() {
  const counts = { ORDER: 0, HOLD: 0, REDUCE: 0, approved: 0, rejected: 0 };
  RECOMMENDATIONS.forEach(r => {
    if (r.status === 'approved') counts.approved++;
    else if (r.status === 'rejected') counts.rejected++;
    else counts[r.action]++;
  });
  const setEl = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setEl('cnt-order', counts.ORDER);
  setEl('cnt-hold', counts.HOLD);
  setEl('cnt-reduce', counts.REDUCE);
  setEl('cnt-approved', counts.approved);
  setEl('cnt-rejected', counts.rejected);

  // Update nav badge
  const navBadge = document.querySelector('[data-page="recommendations"] .warn-badge');
  const pendingTotal = counts.ORDER + counts.HOLD + counts.REDUCE;
  if (navBadge) navBadge.textContent = pendingTotal;
}

// ─── AGENT PAGE ───────────────────────────────────────────────────────
function initAgentPage() {
  populateAgentLog(AGENT_LOG);
  populateConflicts();
  initAgentTooltips();
}

function populateAgentLog(entries) {
  const log = document.getElementById('agentLog');
  if (!log) return;
  log.innerHTML = entries.map(e => `
    <div class="log-entry" data-type="${e.type}">
      <span class="log-time">[${escapeHTML(e.time)}]</span>
      <span class="log-agent ${escapeHTML(e.cls)}">${escapeHTML(e.agent)}</span>
      <span class="log-msg ${e.type === 'decision' ? 'log-type-decision' : e.type === 'conflict' ? 'log-type-conflict' : ''}">${escapeHTML(e.msg)}</span>
    </div>`).join('');
}

function populateConflicts() {
  const tbody = document.getElementById('body-conflicts');
  if (!tbody) return;
  tbody.innerHTML = CONFLICTS.map(c => `<tr>
    <td class="mono">${escapeHTML(c.cycle)}</td>
    <td class="text-blue">${escapeHTML(c.agentA)}</td>
    <td class="text-purple">${escapeHTML(c.agentB)}</td>
    <td><span class="badge badge-high">${escapeHTML(c.type)}</span></td>
    <td style="max-width:180px; white-space:normal; font-size:12px">${escapeHTML(c.posA)}</td>
    <td style="max-width:180px; white-space:normal; font-size:12px">${escapeHTML(c.posB)}</td>
    <td style="max-width:200px; white-space:normal; font-size:12px; color:var(--green-400)">${escapeHTML(c.resolution)}</td>
    <td><span class="badge ${c.status==='Resolved'?'badge-ok':'badge-warn'}">${escapeHTML(c.status)}</span></td>
  </tr>`).join('');
}

function initAgentTooltips() {
  const nodes = document.querySelectorAll('.flow-node[data-tooltip]');
  const tooltip = document.getElementById('fnTooltip');
  if (!tooltip) return;

  nodes.forEach(node => {
    if (node.dataset.tooltipInitialized) return;
    node.dataset.tooltipInitialized = 'true';
    node.addEventListener('mouseenter', (e) => {
      tooltip.textContent = node.dataset.tooltip;
      tooltip.classList.remove('hidden');
    });
    node.addEventListener('mousemove', (e) => {
      tooltip.style.left = (e.clientX + 16) + 'px';
      tooltip.style.top  = (e.clientY + 10) + 'px';
    });
    node.addEventListener('mouseleave', () => {
      tooltip.classList.add('hidden');
    });
  });
}

// Log filter buttons
document.addEventListener('click', (e) => {
  if (!e.target.classList.contains('log-btn')) return;
  if (e.target.id === 'run-agent-cycle') return;
  document.querySelectorAll('.log-btn').forEach(b => b.classList.remove('active'));
  e.target.classList.add('active');
  const filter = e.target.id;
  const entries = filter === 'log-all' ? AGENT_LOG :
                  filter === 'log-decisions' ? AGENT_LOG.filter(e => e.type === 'decision') :
                  AGENT_LOG.filter(e => e.type === 'conflict');
  populateAgentLog(entries);
});

// ─── SCENARIO SIMULATION ──────────────────────────────────────────────
function initScenarioControls() {
  const sliders = {
    shock:   { el: document.getElementById('sl-shock'),   lbl: document.getElementById('lbl-shock'),   format: v => v + '%' },
    lt:      { el: document.getElementById('sl-lt'),      lbl: document.getElementById('lbl-lt'),      format: v => v + '%' },
    sup:     { el: document.getElementById('sl-sup'),     lbl: document.getElementById('lbl-sup'),     format: v => `${v} of 5` },
    ss:      { el: document.getElementById('sl-ss'),      lbl: document.getElementById('lbl-ss'),      format: v => parseFloat(v).toFixed(1) + '×' },
  };

  Object.values(sliders).forEach(({ el, lbl, format }) => {
    if (!el) return;
    el.addEventListener('input', () => { lbl.textContent = format(el.value); });
  });

  const btn = document.getElementById('btn-run-scenario');
  if (btn) btn.addEventListener('click', runScenario);
}

function runScenario() {
  const shock = parseFloat(document.getElementById('sl-shock').value) / 100;
  const ltInc = parseFloat(document.getElementById('sl-lt').value) / 100;
  const supsDis = parseInt(document.getElementById('sl-sup').value, 10);
  const ssMult = parseFloat(document.getElementById('sl-ss').value);
  const button = document.getElementById('btn-run-scenario');
  if (button) button.disabled = true;
  apiRequest('/scenario', {
    method: 'POST',
    body: JSON.stringify({
      demand_shock: shock,
      lead_time_increase: ltInc,
      disrupted_suppliers: supsDis,
      safety_stock_multiplier: ssMult
    })
  }).then(result => {
    const newSO = result.stockout_risk_pct;
    const revLoss = result.estimated_lost_revenue;
    const newSS = result.safety_stock_units;
    const addCost = result.additional_holding_cost;
    const baseSS = result.baseline_safety_stock_units;

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const setClass = (id, cls) => { const el = document.getElementById(id); if (el) el.className = 'kpi-delta ' + cls; };

    setVal('scen-so', newSO.toFixed(1) + '%');
    setClass('scen-so-d', newSO > 5 ? 'delta-neg' : newSO > 2 ? 'delta-neutral' : 'delta-pos');
    setVal('scen-so-d', `Dataset-based stress estimate · ${result.simulation_scope}`);

    setVal('scen-rev', fmtMoney(revLoss));
    setClass('scen-rev-d', revLoss > 50000 ? 'delta-neg' : revLoss > 10000 ? 'delta-neutral' : 'delta-pos');
    setVal('scen-rev-d', 'Estimated from retail prices and inventory exposure');

    setVal('scen-ss-v', newSS.toFixed(1) + ' u');
    setVal('scen-ss-d', `Baseline average: ${baseSS.toFixed(1)} u`);

    setVal('scen-cost', fmtMoney(addCost));
    setClass('scen-cost-d', addCost > 100000 ? 'delta-neg' : 'delta-neutral');
    setVal('scen-cost-d', 'Estimated additional 90-day holding cost');

    const res = document.getElementById('scenario-results');
    if (res) res.classList.remove('hidden');
    if (CHARTS.riskMc) {
      CHARTS.riskMc.data.labels = result.monte_carlo.days.map(day => day % 10 === 0 ? `Day ${day}` : '');
      CHARTS.riskMc.data.datasets[0].data = result.monte_carlo.p90;
      CHARTS.riskMc.data.datasets[1].data = result.monte_carlo.p10;
      CHARTS.riskMc.data.datasets[2].data = result.monte_carlo.p50;
      CHARTS.riskMc.update();
    }
    if (CHARTS.riskSo) {
      const baseRisk = Math.max(0.1, result.stockout_risk_pct);
      const weights = [0.85, 0.95, 1.15, 0.9, 1.05, 1.1];
      const stressed = CHARTS.riskSo.data.labels.map((_, idx) => +(baseRisk * weights[idx % weights.length]).toFixed(1));
      CHARTS.riskSo.data.datasets[0].data = stressed;
      CHARTS.riskSo.data.datasets[0].backgroundColor = stressed.map(v => v > 15 ? 'rgba(244,63,94,0.8)' : v > 5 ? 'rgba(245,158,11,0.8)' : 'rgba(16,185,129,0.75)');
      CHARTS.riskSo.update();
    }
    if (CHARTS.riskShock) {
      const baseDOC = [22, 18, 16, 14.3, 12, 10, 7, 4];
      const baseCost = [-3.2, -1.8, -0.9, 0, 1.2, 2.4, 5.1, 9.6];
      const docScale = ssMult / Math.max(0.5, 1 + shock);
      const costScale = 1 + ltInc + (supsDis * 0.15);
      CHARTS.riskShock.data.datasets[0].data = baseDOC.map(v => +(v * docScale).toFixed(1));
      CHARTS.riskShock.data.datasets[1].data = baseCost.map(v => +(v * costScale).toFixed(2));
      CHARTS.riskShock.update();
    }
    if (CHARTS.riskConc && CHARTS.riskConc.$baseData === undefined) {
      CHARTS.riskConc.$baseData = [...CHARTS.riskConc.data.datasets[0].data];
    }
    if (CHARTS.riskConc && CHARTS.riskConc.$baseData) {
      CHARTS.riskConc.data.datasets[0].data = CHARTS.riskConc.$baseData.map((v, idx) =>
        idx < supsDis ? +(v * 1.45).toFixed(2) : v
      );
      CHARTS.riskConc.update();
    }
    showToast('Dataset-backed scenario analysis complete.', 'blue');
  }).catch(error => {
    showToast(`Scenario analysis failed: ${error.message}`, 'amber');
  }).finally(() => {
    if (button) button.disabled = false;
  });
}

// ─── ALERT STRIP ──────────────────────────────────────────────────────
function initAlertStrip() {
  const closeBtn = document.getElementById('alertStripClose');
  const strip = document.getElementById('alertStrip');
  if (closeBtn && strip) {
    closeBtn.addEventListener('click', () => {
      strip.style.opacity = '0';
      strip.style.transform = 'translateY(-100%)';
      setTimeout(() => strip.style.display = 'none', 300);
    });
  }
}

// ─── CHART VIEW TOGGLES ───────────────────────────────────────────────
function initChartToggles() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.chart-toggle');
    if (!btn) return;
    const target = btn.dataset.target;
    const view   = btn.dataset.view;
    if (!target || !CHARTS[target]) return;

    btn.closest('.chart-btns').querySelectorAll('.chart-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    // Flip exec demand chart between bar and horizontal bar
    if (target === 'execDemand') {
      CHARTS[target].config.options.indexAxis = view === 'horizontalBar' ? 'y' : 'x';
      CHARTS[target].update();
    }
  });
}

// ─── TOAST NOTIFICATIONS ──────────────────────────────────────────────
function showToast(msg, color = 'blue') {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.style.cssText = `
    position: fixed; bottom: 24px; right: 24px; z-index: 9999;
    background: var(--navy-800); border: 1px solid var(--border-bright);
    border-left: 4px solid ${color === 'green' ? 'var(--green-400)' : color === 'amber' ? 'var(--amber-400)' : 'var(--blue-400)'};
    border-radius: 10px; padding: 12px 18px;
    font-size: 13px; color: var(--text-primary);
    box-shadow: 0 8px 32px rgba(0,0,0,0.5);
    animation: toastIn 0.3s ease;
    max-width: 360px;
  `;
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'toastOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Add toast animations
const toastStyle = document.createElement('style');
toastStyle.textContent = `
  @keyframes toastIn { from { opacity:0; transform:translateX(30px); } to { opacity:1; transform:translateX(0); } }
  @keyframes toastOut { from { opacity:1; transform:translateX(0); } to { opacity:0; transform:translateX(30px); } }
`;
document.head.appendChild(toastStyle);

// ─── AI COPILOT ───────────────────────────────────────────────────────
function initCopilot() {
  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('chatSend');
  const window_ = document.getElementById('chatWindow');

  if (!input || !sendBtn || !window_) return;

  function sendMessage() {
    const msg = input.value.trim();
    if (!msg) return;
    appendUserMessage(msg);
    input.value = '';
    input.style.height = 'auto';
    showTyping();
    apiRequest('/copilot', { method: 'POST', body: JSON.stringify({ question: msg }) })
      .then(result => {
        removeTyping();
        appendAssistantMessage(result.answer);
      })
      .catch(error => {
      removeTyping();
        showToast(`Copilot request failed: ${error.message}`, 'amber');
      });
  }

  sendBtn.addEventListener('click', sendMessage);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });

  // Prompt chips
  document.querySelectorAll('.prompt-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      input.value = chip.dataset.p;
      sendMessage();
    });
  });
}

function appendUserMessage(msg) {
  const win = document.getElementById('chatWindow');
  if (!win) return;
  const div = document.createElement('div');
  div.className = 'chat-msg chat-user';
  div.innerHTML = `
    <div class="chat-avatar" style="background:var(--navy-700); font-size:12px; color:var(--text-muted);">G2</div>
    <div class="chat-bubble">${escapeHTML(msg)}</div>`;
  win.appendChild(div);
  win.scrollTop = win.scrollHeight;
}

function showTyping() {
  const win = document.getElementById('chatWindow');
  if (!win) return;
  const div = document.createElement('div');
  div.className = 'chat-msg chat-assist';
  div.id = 'typingIndicator';
  div.innerHTML = `
    <div class="chat-avatar" style="background:linear-gradient(135deg,#60a5fa,#a78bfa);">🎯</div>
    <div class="chat-bubble"><div class="typing-indicator"><div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div></div></div>`;
  win.appendChild(div);
  win.scrollTop = win.scrollHeight;
}

function removeTyping() {
  const el = document.getElementById('typingIndicator');
  if (el) el.remove();
}

function appendAssistantMessage(msg) {
  const win = document.getElementById('chatWindow');
  if (!win) return;
  const div = document.createElement('div');
  div.className = 'chat-msg chat-assist';
  // Convert basic markdown-like formatting
  const formatted = escapeHTML(msg)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>')
    .replace(/^/, '<p>').replace(/$/, '</p>')
    .replace(/\| /g, '<td style="padding:4px 8px;border:1px solid rgba(255,255,255,0.07);">')
    .replace(/ \|/g, '</td>')
    .replace(/\|---.*?\|/g, '')
    .replace(/<td>\| #/g, '<tr><td style="padding:4px 8px;border:1px solid rgba(255,255,255,0.07);">#')
    .replace(/- (.+)/g, '<li>$1</li>');
  div.innerHTML = `
    <div class="chat-avatar" style="background:linear-gradient(135deg,#60a5fa,#a78bfa);">🎯</div>
    <div class="chat-bubble">${formatted}</div>`;
  win.appendChild(div);
  win.scrollTop = win.scrollHeight;

  // Hide chips after first real interaction
  const chips = document.getElementById('promptChips');
  if (chips) chips.style.display = 'none';
}

// ─── INIT ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  setBackendStatus(false);
  // Nav clicks
  document.querySelectorAll('.nav-item[data-page]').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(item.dataset.page);
    });
  });

  // Init executive charts immediately (it's the landing page)
  chartsInitialized['executive'] = true;
  setTimeout(() => {
    initExecutiveCharts();
    if (dashboardData) updateDashboardWidgets(dashboardData);
  }, 100);

  // Scenario sliders
  initScenarioControls();

  // Alert strip
  initAlertStrip();

  // Chart view toggles
  initChartToggles();

  // Demand Forecasting dropdown filters
  initDemandControls();

  // Copilot
  initCopilot();

  // Product Studio
  initProductStudio();

  // Recommendations toolbar
  const recPills = document.getElementById('recFilterPills');
  if (recPills) {
    recPills.addEventListener('click', (e) => {
      const pill = e.target.closest('.rec-pill');
      if (!pill) return;
      recPills.querySelectorAll('.rec-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      recFilter = pill.dataset.filter || 'all';
      renderRecommendations();
    });
  }
  const recSearch = document.getElementById('recSearchInput');
  if (recSearch) {
    recSearch.addEventListener('input', (e) => {
      recSearchQuery = e.target.value || '';
      renderRecommendations();
    });
  }
  const approveAllBtn = document.getElementById('recApproveAllBtn');
  if (approveAllBtn) {
    approveAllBtn.addEventListener('click', async () => {
      const pending = RECOMMENDATIONS.filter(r => r.status === 'pending');
      for (const rec of pending) {
        await approveRec(rec.id);
      }
    });
  }

  const runCycleButton = document.getElementById('run-agent-cycle');
  if (runCycleButton) runCycleButton.addEventListener('click', runAgentCycle);
  refreshDashboard().catch(() => {});
});

// ─── PRODUCT STUDIO (CRUD + AGENT RUNNER) ─────────────────────────────
function initProductStudio() {
  const form = document.getElementById('ps-product-form');
  if (!form) return;

  const skuInput = document.getElementById('ps-sku-id');
  const formTitle = document.getElementById('ps-form-title');
  const submitBtn = document.getElementById('ps-submit-btn');
  const saveAndRunBtn = document.getElementById('ps-save-and-run-btn');
  const resetBtn = document.getElementById('ps-reset-btn');
  const statusMsg = document.getElementById('ps-status-msg');
  const tbody = document.getElementById('ps-products-tbody');
  const resultsTitle = document.getElementById('ps-results-title');
  const resultsSubtitle = document.getElementById('ps-results-subtitle');
  const resultsBody = document.getElementById('ps-results-body');

  let editingSku = null;
  let cachedProducts = [];

  function setStatus(text, isError = false) {
    statusMsg.textContent = text;
    statusMsg.style.color = isError ? '#f87171' : '#38bdf8';
  }

  function readPayload() {
    return {
      sku_id: skuInput.value.trim().toUpperCase(),
      product_name: document.getElementById('ps-product-name').value.trim(),
      category: document.getElementById('ps-category').value,
      store_id: document.getElementById('ps-store-id').value.trim().toUpperCase(),
      supplier_id: document.getElementById('ps-supplier-id').value.trim().toUpperCase(),
      supplier_name: document.getElementById('ps-supplier-name').value.trim(),
      unit_cost: parseFloat(document.getElementById('ps-unit-cost').value),
      selling_price: parseFloat(document.getElementById('ps-selling-price').value),
      daily_demand_mean: parseFloat(document.getElementById('ps-demand-mean').value),
      daily_demand_std: parseFloat(document.getElementById('ps-demand-std').value),
      available_inventory: parseFloat(document.getElementById('ps-inventory').value),
      lead_time_days: parseFloat(document.getElementById('ps-lead-time').value),
      lead_time_std_days: parseFloat(document.getElementById('ps-lead-std').value),
      otif_pct: parseFloat(document.getElementById('ps-otif').value),
      default_moq: parseInt(document.getElementById('ps-moq').value, 10),
    };
  }

  function resetForm() {
    editingSku = null;
    form.reset();
    skuInput.disabled = false;
    formTitle.textContent = 'Add New Product';
    submitBtn.textContent = 'Save Product';
    setStatus('');
  }

  function populateForm(product) {
    editingSku = product.sku_id;
    skuInput.value = product.sku_id;
    skuInput.disabled = true;
    document.getElementById('ps-product-name').value = product.product_name;
    document.getElementById('ps-category').value = product.category;
    document.getElementById('ps-store-id').value = product.store_id;
    document.getElementById('ps-supplier-id').value = product.supplier_id;
    document.getElementById('ps-supplier-name').value = product.supplier_name;
    document.getElementById('ps-unit-cost').value = product.unit_cost;
    document.getElementById('ps-selling-price').value = product.selling_price;
    document.getElementById('ps-demand-mean').value = product.daily_demand_mean;
    document.getElementById('ps-demand-std').value = product.daily_demand_std;
    document.getElementById('ps-inventory').value = product.available_inventory;
    document.getElementById('ps-lead-time').value = product.lead_time_days;
    document.getElementById('ps-lead-std').value = product.lead_time_std_days;
    document.getElementById('ps-otif').value = product.otif_pct;
    document.getElementById('ps-moq').value = product.default_moq;
    formTitle.textContent = `Edit Product: ${product.sku_id}`;
    submitBtn.textContent = 'Update Product';
    setStatus(`Editing ${product.sku_id}`);
  }

  function renderAgentResult(result) {
    if (!result) {
      resultsTitle.textContent = 'Agent Execution Results';
      resultsSubtitle.textContent = 'Select a product and click "Run Agents" to view the 6-agent analysis';
      resultsBody.className = 'ps-results-empty';
      resultsBody.innerHTML = 'No agent run selected yet.';
      return;
    }

    const orch = result.orchestrator;
    resultsTitle.textContent = `Agent Execution Results — ${result.sku_id} (${result.product_name})`;
    resultsSubtitle.textContent = `Last run: ${result.run_at} | Orchestrator Confidence: ${(orch.confidence * 100).toFixed(0)}% | Urgency: ${orch.urgency}`;
    resultsBody.className = '';
    resultsBody.innerHTML = `
      <div class="ps-orch-banner">
        <div>
          <div style="font-size:12px;color:#94a3b8;">ORCH-00 Master Consensus</div>
          <div style="font-size:16px;font-weight:700;color:#f8fafc;margin-top:2px;">${orch.action}</div>
          <div style="font-size:13px;color:#cbd5e1;margin-top:4px;">${orch.summary}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:12px;color:#94a3b8;">Confidence</div>
          <div style="font-size:20px;font-weight:700;color:#38bdf8;">${(orch.confidence * 100).toFixed(0)}%</div>
        </div>
      </div>
      <div class="ps-agents-grid">
        ${result.agents.map(agent => `
          <div class="ps-agent-card">
            <div class="ps-agent-head">
              <span>${agent.id} · ${agent.name}</span>
              <span style="color:#4ade80;">${agent.status}</span>
            </div>
            <div class="ps-agent-headline">${agent.headline}</div>
            <div class="ps-agent-metrics">
              ${Object.entries(agent.metrics).map(([k, v]) => `
                <div><span style="color:#94a3b8;">${k.replace(/_/g, ' ')}:</span> <strong>${v}</strong></div>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderTable() {
    if (!cachedProducts.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="ps-empty">No custom products yet. Add one using the form.</td></tr>';
      return;
    }
    tbody.innerHTML = cachedProducts.map(p => {
      const lastAction = p.last_agent_result ? p.last_agent_result.orchestrator.action : 'Not Run';
      return `
        <tr>
          <td><strong>${p.sku_id}</strong></td>
          <td>${p.product_name}<div style="font-size:11px;color:#94a3b8;">${p.category} · ${p.store_id}</div></td>
          <td>${p.available_inventory}</td>
          <td>${p.daily_demand_mean}/d</td>
          <td>${lastAction}</td>
          <td>
            <div class="ps-action-btns">
              <button type="button" class="ps-btn-sm run" data-action="run" data-sku="${p.sku_id}">Run Agents</button>
              <button type="button" class="ps-btn-sm" data-action="edit" data-sku="${p.sku_id}">Edit</button>
              <button type="button" class="ps-btn-sm del" data-action="delete" data-sku="${p.sku_id}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function loadProducts() {
    const res = await fetch('/api/products');
    if (!res.ok) return;
    const data = await res.json();
    cachedProducts = data.products || [];
    renderTable();
  }

  async function saveProduct() {
    const payload = readPayload();
    const url = editingSku ? `/api/products/${encodeURIComponent(editingSku)}` : '/api/products';
    const method = editingSku ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || 'Failed to save product');
    }
    await loadProducts();
    return data.product;
  }

  async function runAgentsForSku(skuId) {
    setStatus(`Running 6-agent pipeline for ${skuId}...`);
    const res = await fetch(`/api/products/${encodeURIComponent(skuId)}/run-agents`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || 'Failed to run agents');
    }
    renderAgentResult(data.result);
    await loadProducts();
    setStatus(`Agents completed for ${skuId}.`);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const saved = await saveProduct();
      setStatus(`Saved ${saved.sku_id}.`);
      resetForm();
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  saveAndRunBtn.addEventListener('click', async () => {
    try {
      const saved = await saveProduct();
      await runAgentsForSku(saved.sku_id);
      resetForm();
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  resetBtn.addEventListener('click', resetForm);

  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, sku } = btn.dataset;
    const product = cachedProducts.find(p => p.sku_id === sku);
    try {
      if (action === 'edit' && product) {
        populateForm(product);
      } else if (action === 'delete') {
        const res = await fetch(`/api/products/${encodeURIComponent(sku)}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Delete failed');
        if (editingSku === sku) resetForm();
        await loadProducts();
        setStatus(`Deleted ${sku}.`);
      } else if (action === 'run') {
        await runAgentsForSku(sku);
      }
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  loadProducts().catch(() => {});
}
