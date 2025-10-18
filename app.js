/* eslint-disable no-undef */
const currencyBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberBR = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const percentBR = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toDecimal(percent) {
  return Number(percent) / 100;
}

function annualToMonthlyRate(annualRateDecimal) {
  return Math.pow(1 + annualRateDecimal, 1 / 12) - 1;
}

function getFormScenario(form) {
  const fd = new FormData(form);
  const name = (fd.get('name') || '').toString().trim() || (form.id.includes('A') ? 'Cenário A' : 'Cenário B');
  const initial = Number(fd.get('initial') || 0);
  const monthly = Number(fd.get('monthly') || 0);
  const annualRate = toDecimal(Number(fd.get('annualRate') || 0));
  const annualInflation = toDecimal(Number(fd.get('annualInflation') || 0));
  const taxRate = toDecimal(Number(fd.get('taxRate') || 0));
  const years = Math.max(1, Number(fd.get('years') || 1));
  const adjustInflation = fd.get('adjustInflation') === 'on';
  const months = years * 12;
  const monthlyRate = annualToMonthlyRate(annualRate);
  const monthlyInflationRate = annualToMonthlyRate(annualInflation);
  return {
    name, initial, monthly, annualRate, annualInflation, taxRate, years, months, monthlyRate, monthlyInflationRate, adjustInflation,
  };
}

function simulateScenario({ name, initial, monthly, months, monthlyRate, monthlyInflationRate, taxRate, adjustInflation }) {
  const schedule = [];
  let balance = initial;
  let cumulativeInflation = 1;
  let totalContribution = initial;
  let totalInterest = 0;

  for (let i = 1; i <= months; i += 1) {
    const interest = balance * monthlyRate;
    const contribution = monthly;
    const startBalance = balance;
    const endBalanceBefore = startBalance + interest + contribution;
    balance = endBalanceBefore;
    totalContribution += contribution;
    totalInterest += interest;
    cumulativeInflation *= (1 + monthlyInflationRate);

    const row = {
      period: i,
      startBalance,
      contribution,
      interest,
      taxes: 0,
      endBalance: endBalanceBefore,
      endBalanceReal: adjustInflation ? (endBalanceBefore / cumulativeInflation) : endBalanceBefore,
    };
    schedule.push(row);
  }

  const profit = balance - totalContribution;
  const taxes = Math.max(0, profit) * taxRate;
  balance -= taxes;
  if (schedule.length > 0) {
    const last = schedule[schedule.length - 1];
    last.taxes = taxes;
    last.endBalance = balance;
    last.endBalanceReal = adjustInflation ? (balance / cumulativeInflation) : balance;
  }

  const finalNominal = balance;
  const finalReal = schedule.length ? schedule[schedule.length - 1].endBalanceReal : balance;
  return {
    name,
    schedule,
    summary: {
      name,
      initial,
      totalContribution,
      totalInterest,
      taxes,
      finalNominal,
      finalReal,
      absoluteGain: finalNominal - totalContribution,
      roi: totalContribution > 0 ? (finalNominal / totalContribution - 1) : 0,
    },
  };
}

function aggregateSchedule(schedule, granularity) {
  if (granularity === 'monthly') {
    const labels = schedule.map(r => `M${r.period}`);
    const nominal = schedule.map(r => r.endBalance);
    const real = schedule.map(r => r.endBalanceReal);
    const aportes = schedule.map(r => r.contribution);
    const juros = schedule.map(r => r.interest);
    const impostos = schedule.map(r => r.taxes);
    return { labels, nominal, real, aportes, juros, impostos };
  }
  // yearly aggregation
  const years = Math.ceil(schedule.length / 12);
  const labels = [];
  const nominal = [];
  const real = [];
  const aportes = [];
  const juros = [];
  const impostos = [];
  for (let y = 1; y <= years; y += 1) {
    const slice = schedule.slice((y - 1) * 12, y * 12);
    labels.push(`Ano ${y}`);
    nominal.push(slice[slice.length - 1].endBalance);
    real.push(slice[slice.length - 1].endBalanceReal);
    aportes.push(slice.reduce((s, r) => s + r.contribution, 0));
    juros.push(slice.reduce((s, r) => s + r.interest, 0));
    impostos.push(slice.reduce((s, r) => s + r.taxes, 0));
  }
  return { labels, nominal, real, aportes, juros, impostos };
}

function renderSummary(a, b) {
  const el = document.getElementById('summary');
  const items = [];
  function card(title, aVal, bVal, fmt = (v) => v) {
    items.push(`
      <div class="item">
        <div class="label">${title}</div>
        <div class="value">A: ${fmt(aVal)}</div>
        <div class="value">B: ${fmt(bVal)}</div>
      </div>
    `);
  }
  card('Final (nominal)', a.summary.finalNominal, b.summary.finalNominal, currencyBRL.format);
  card('Final (real)', a.summary.finalReal, b.summary.finalReal, currencyBRL.format);
  card('Total aportado', a.summary.totalContribution, b.summary.totalContribution, currencyBRL.format);
  card('Juros acumulados', a.summary.totalInterest, b.summary.totalInterest, currencyBRL.format);
  card('Impostos', a.summary.taxes, b.summary.taxes, currencyBRL.format);
  card('Rentabilidade', a.summary.roi, b.summary.roi, percentBR.format);

  // vantagem final nominal
  const advantage = b.summary.finalNominal - a.summary.finalNominal;
  items.push(`
    <div class="item">
      <div class="label">Vantagem B vs A (nominal)</div>
      <div class="value" style="color:${advantage>=0 ? 'var(--accent)' : 'var(--danger)'}">${currencyBRL.format(advantage)}</div>
      <div class="small">${advantage>=0 ? 'B maior que A' : 'A maior que B'}</div>
    </div>
  `);

  el.innerHTML = items.join('');
}

let chartInstance = null;
function renderChart(aAgg, bAgg, granularity) {
  const ctx = document.getElementById('resultsChart');
  if (chartInstance) {
    chartInstance.destroy();
  }
  const data = {
    labels: aAgg.labels,
    datasets: [
      {
        label: 'A (nominal)',
        data: aAgg.nominal,
        borderColor: '#4ea1f3',
        backgroundColor: 'rgba(78,161,243,0.15)',
        tension: 0.2,
        fill: false,
      },
      {
        label: 'B (nominal)',
        data: bAgg.nominal,
        borderColor: '#7ee787',
        backgroundColor: 'rgba(126,231,135,0.15)',
        tension: 0.2,
        fill: false,
      },
      {
        label: 'A (real)',
        data: aAgg.real,
        borderDash: [6,4],
        borderColor: '#4ea1f3',
        backgroundColor: 'transparent',
        tension: 0.2,
        fill: false,
      },
      {
        label: 'B (real)',
        data: bAgg.real,
        borderDash: [6,4],
        borderColor: '#7ee787',
        backgroundColor: 'transparent',
        tension: 0.2,
        fill: false,
      },
    ],
  };
  chartInstance = new Chart(ctx, {
    type: 'line',
    data,
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${currencyBRL.format(c.raw)}`,
          },
        },
      },
      scales: {
        y: { ticks: { callback: (v) => currencyBRL.format(v) } },
      },
    },
  });
}

function renderTable(schedule, granularity) {
  const tbody = document.getElementById('resultsTableBody');
  const agg = aggregateSchedule(schedule, granularity);
  const rows = [];
  for (let i = 0; i < agg.labels.length; i += 1) {
    rows.push(`
      <tr>
        <td>${agg.labels[i]}</td>
        <td>${currencyBRL.format(agg.aportes[i])}</td>
        <td>${currencyBRL.format(agg.juros[i])}</td>
        <td>${currencyBRL.format(agg.impostos[i])}</td>
        <td>${currencyBRL.format(agg.nominal[i])}</td>
        <td>${currencyBRL.format(agg.real[i])}</td>
      </tr>
    `);
  }
  tbody.innerHTML = rows.join('');
}

function exportCSV(a, b) {
  function csvEscape(v) { return String(v).replaceAll('"', '""'); }
  function scheduleToCsv(name, s) {
    const lines = ['Cenario,Periodo,Inicio,Aporte,Juros,Impostos,SaldoNominal,SaldoReal'];
    for (const r of s) {
      lines.push([
        csvEscape(name),
        r.period,
        r.startBalance,
        r.contribution,
        r.interest,
        r.taxes,
        r.endBalance,
        r.endBalanceReal,
      ].join(','));
    }
    return lines.join('\n');
  }
  const csv = [scheduleToCsv(a.summary.name, a.schedule), scheduleToCsv(b.summary.name, b.schedule)].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const aEl = document.createElement('a');
  aEl.href = url;
  aEl.download = 'simulacao_juros_compostos.csv';
  document.body.appendChild(aEl);
  aEl.click();
  document.body.removeChild(aEl);
  URL.revokeObjectURL(url);
}

function saveState() {
  const state = {
    theme: document.body.getAttribute('data-theme') || 'light',
    a: Object.fromEntries(new FormData(document.getElementById('scenarioAForm')).entries()),
    b: Object.fromEntries(new FormData(document.getElementById('scenarioBForm')).entries()),
    granularity: document.getElementById('granularitySelect').value,
    tableGranularity: document.getElementById('tableGranularitySelect').value,
  };
  localStorage.setItem('simuladorJurosState', JSON.stringify(state));
}

function loadState() {
  const raw = localStorage.getItem('simuladorJurosState');
  if (!raw) return false;
  try {
    const state = JSON.parse(raw);
    document.body.setAttribute('data-theme', state.theme || 'light');
    document.getElementById('themeToggle').checked = (state.theme === 'dark');

    function assign(formId, entries) {
      if (!entries) return;
      const form = document.getElementById(formId);
      for (const [k, v] of Object.entries(entries)) {
        const input = form.querySelector(`[name="${k}"]`);
        if (!input) continue;
        if (input.type === 'checkbox') input.checked = v === 'on' || v === true;
        else input.value = v;
      }
    }
    assign('scenarioAForm', state.a);
    assign('scenarioBForm', state.b);

    if (state.granularity) document.getElementById('granularitySelect').value = state.granularity;
    if (state.tableGranularity) document.getElementById('tableGranularitySelect').value = state.tableGranularity;
    return true;
  } catch (_) {
    return false;
  }
}

function setThemeFromToggle() {
  const dark = document.getElementById('themeToggle').checked;
  document.body.setAttribute('data-theme', dark ? 'dark' : 'light');
}

function requiredMonthlyContribution({ target, years, initial = 0, annualRate, annualInflation = 0, adjustInflation = false }) {
  const rNom = annualToMonthlyRate(annualRate);
  const rInf = annualToMonthlyRate(annualInflation);
  const r = adjustInflation ? ((1 + rNom) / (1 + rInf) - 1) : rNom;
  const n = years * 12;
  if (Math.abs(r) < 1e-10) {
    const pmt = (target - initial) / n;
    return Math.max(0, pmt);
  }
  const factor = Math.pow(1 + r, n);
  const pmt = (target - initial * factor) * (r / (factor - 1));
  return Math.max(0, pmt);
}

function requiredMonthsToReach({ target, monthly, initial = 0, annualRate, annualInflation = 0, adjustInflation = false }) {
  const rNom = annualToMonthlyRate(annualRate);
  const rInf = annualToMonthlyRate(annualInflation);
  const r = adjustInflation ? ((1 + rNom) / (1 + rInf) - 1) : rNom;
  if (Math.abs(r) < 1e-10) {
    if (monthly <= 0) return Infinity;
    return Math.ceil((target - initial) / monthly);
  }
  const top = target + (monthly / r);
  const bottom = initial + (monthly / r);
  if (top <= 0 || bottom <= 0 || top <= bottom) return Infinity;
  const n = Math.log(top / bottom) / Math.log(1 + r);
  return Math.ceil(n);
}

function attachEvents() {
  // Theme
  const themeToggle = document.getElementById('themeToggle');
  themeToggle.addEventListener('change', () => { setThemeFromToggle(); saveState(); });

  // Reset
  document.getElementById('resetBtn').addEventListener('click', () => {
    localStorage.removeItem('simuladorJurosState');
    window.location.reload();
  });

  // Simulate
  document.getElementById('simulateBtn').addEventListener('click', () => {
    runSimulation();
    saveState();
  });

  // Export
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    if (!lastResults) return;
    exportCSV(lastResults.a, lastResults.b);
  });

  // Save/Load
  document.getElementById('saveBtn').addEventListener('click', () => saveState());
  document.getElementById('loadBtn').addEventListener('click', () => { loadState(); runSimulation(); });

  // Table radios
  for (const input of document.querySelectorAll('input[name="tableScenario"]')) {
    input.addEventListener('change', () => {
      if (!lastResults) return;
      const scenario = document.querySelector('input[name="tableScenario"]:checked').value;
      const granularity = document.getElementById('tableGranularitySelect').value;
      renderTable(scenario === 'A' ? lastResults.a.schedule : lastResults.b.schedule, granularity);
    });
  }
  document.getElementById('tableGranularitySelect').addEventListener('change', () => {
    if (!lastResults) return;
    const scenario = document.querySelector('input[name="tableScenario"]:checked').value;
    const granularity = document.getElementById('tableGranularitySelect').value;
    renderTable(scenario === 'A' ? lastResults.a.schedule : lastResults.b.schedule, granularity);
  });

  // Chart granularity
  document.getElementById('granularitySelect').addEventListener('change', () => {
    if (!lastResults) return;
    const granularity = document.getElementById('granularitySelect').value;
    const aAgg = aggregateSchedule(lastResults.a.schedule, granularity);
    const bAgg = aggregateSchedule(lastResults.b.schedule, granularity);
    renderChart(aAgg, bAgg, granularity);
  });

  // Goals calculators
  document.getElementById('calcRequiredContributionBtn').addEventListener('click', () => {
    const target = Number(document.getElementById('goalTargetAmount').value || 0);
    const years = Number(document.getElementById('goalYears').value || 1);
    const annualRate = toDecimal(Number(document.getElementById('goalAnnualRate').value || 0));
    const adjustInflation = document.getElementById('goalAdjustInflation').checked;
    const annualInflation = toDecimal(Number(document.getElementById('goalAnnualInflation').value || 0));
    const pmt = requiredMonthlyContribution({ target, years, initial: 0, annualRate, annualInflation, adjustInflation });
    document.getElementById('requiredContributionResult').textContent = `Aporte mensal necessário: ${currencyBRL.format(pmt)}`;
  });

  document.getElementById('calcRequiredTimeBtn').addEventListener('click', () => {
    const target = Number(document.getElementById('timeTargetAmount').value || 0);
    const monthly = Number(document.getElementById('timeMonthlyContribution').value || 0);
    const annualRate = toDecimal(Number(document.getElementById('timeAnnualRate').value || 0));
    const adjustInflation = document.getElementById('timeAdjustInflation').checked;
    const annualInflation = toDecimal(Number(document.getElementById('timeAnnualInflation').value || 0));
    const n = requiredMonthsToReach({ target, monthly, initial: 0, annualRate, annualInflation, adjustInflation });
    if (!isFinite(n)) {
      document.getElementById('requiredTimeResult').textContent = 'Não é possível atingir a meta com os parâmetros informados.';
    } else {
      const years = Math.floor(n / 12);
      const months = n % 12;
      document.getElementById('requiredTimeResult').textContent = `Tempo necessário: ${years} ano(s) e ${months} mês(es) (${n} meses)`;
    }
  });
}

let lastResults = null;
function runSimulation() {
  const a = simulateScenario(getFormScenario(document.getElementById('scenarioAForm')));
  const b = simulateScenario(getFormScenario(document.getElementById('scenarioBForm')));
  lastResults = { a, b };

  renderSummary(a, b);

  const granularity = document.getElementById('granularitySelect').value;
  const aAgg = aggregateSchedule(a.schedule, granularity);
  const bAgg = aggregateSchedule(b.schedule, granularity);
  renderChart(aAgg, bAgg, granularity);

  const tableScenario = document.querySelector('input[name="tableScenario"]:checked').value;
  const tableGranularity = document.getElementById('tableGranularitySelect').value;
  renderTable(tableScenario === 'A' ? a.schedule : b.schedule, tableGranularity);
}

(function init() {
  const loaded = loadState();
  if (!loaded) {
    // default theme: light
    document.body.setAttribute('data-theme', 'light');
    document.getElementById('themeToggle').checked = false;
  }
  attachEvents();
  runSimulation();
})();
