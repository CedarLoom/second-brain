// The dashboard page: renders the data that scripts/dashboard.mjs embeds, with Chart.js, chartjs-chart-matrix and Cytoscape.js.
// Names, decision and task text reach the page as text nodes only. ?share=1 names each person by rank, hides the
// organization, the decision text, the task text and the notes of a folder project; it keeps project names. In roles mode the people are group labels: the page drops the per-person
// views and ?share=1, and groups the network and the commitments by label.
(() => {
  'use strict';
  const data = JSON.parse(document.getElementById('data').textContent);
  const share = !data.roles && new URLSearchParams(location.search).get('share') === '1';
  const who = data.roles ? 'Group' : 'Person';
  const SOURCES = ['log', 'meeting', 'owe', 'wait', 'seen'];
  const THRESHOLDS = [14, 30];
  const PERIODS = [30, 90, 120];
  const DAY = 86400000;
  const today = data.today;
  const shift = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
  const monday = (d) => shift(d, -((new Date(d).getUTCDay() + 6) % 7));
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);

  // A person's rank by interactions up to today; share mode shows the rank in place of the name.
  const past = data.interactions.filter((x) => x.d <= today);
  const total = data.people.map((_, i) => past.filter((x) => x.p === i).length);
  const order = data.people.map((_, i) => i).sort((a, b) => total[b] - total[a] || a - b);
  const name = [];
  order.forEach((p, r) => (name[p] = share ? `Person ${r + 1}` : data.people[p].name));

  // project: the index of the project the decisions log shows, -1 for all.
  const state = { tab: 'overview', period: 90, project: -1 };
  let live = [];

  const el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  };
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const palette = () => ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6'].map(css);

  function table(caption, head, rows) {
    return el(
      'table',
      {},
      el('caption', { textContent: caption }),
      el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col', textContent: h })))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: String(c), className: typeof c === 'number' ? 'n' : '' }))))),
    );
  }

  // One view: a heading, the chart with its aria-label, and the table of the same values under it.
  function view(parent, title, head, rows, draw, height = 300) {
    const sec = el('section', {}, el('h2', { textContent: title }));
    parent.append(sec);
    if (!rows.length) return sec.append(el('p', { className: 'muted', textContent: 'Nothing in this period.' }));
    const box = el('div', { className: 'chart' });
    box.style.height = `${height}px`;
    const canvas = el('canvas', { role: 'img' });
    canvas.setAttribute('aria-label', `${title}. The table below lists the values.`);
    box.append(canvas);
    sec.append(box, table(`${title}: values`, head, rows));
    live.push(new Chart(canvas, draw()));
  }

  const barHeight = (n) => Math.max(160, 40 + n * 26);
  const bars = (labels, sets, horizontal = true, extra = {}) => ({
    type: 'bar',
    data: { labels, datasets: sets.map(([label, values], i) => ({ label, data: values, backgroundColor: palette()[i % 6] })) },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      maintainAspectRatio: false,
      animation: false,
      scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
      ...extra,
    },
  });
  const heat = (xs, ys, points, label) => {
    const max = Math.max(1, ...points.map((p) => p.v));
    return {
      type: 'matrix',
      data: {
        datasets: [
          {
            label,
            data: points,
            backgroundColor: (c) => `rgba(${css('--heat')}, ${0.08 + (0.92 * (c.raw?.v ?? 0)) / max})`,
            width: ({ chart }) => (chart.chartArea || {}).width / xs.length - 2,
            height: ({ chart }) => (chart.chartArea || {}).height / ys.length - 2,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: () => '', label: (c) => `${c.raw.y}, ${c.raw.x}: ${c.raw.v}` } } },
        scales: { x: { type: 'category', labels: xs, offset: true, grid: { display: false } }, y: { type: 'category', labels: ys, offset: true, grid: { display: false } } },
      },
    };
  };

  function compute() {
    const since = shift(today, 1 - state.period);
    const inPeriod = (d) => d >= since && d <= today;
    const ix = data.interactions.filter((x) => inPeriod(x.d));
    const wins = data.wins.filter((w) => inPeriod(w.d));
    const bySource = data.people.map((_, p) => SOURCES.map((s) => ix.filter((x) => x.p === p && x.s === s).length));
    const active = order.filter((p) => sum(bySource[p]) > 0).sort((a, b) => sum(bySource[b]) - sum(bySource[a]));
    const last = data.people.map((_, p) => past.filter((x) => x.p === p).reduce((m, x) => (x.d > m ? x.d : m), ''));
    const links = [];
    for (const p of active) {
      for (const [j, { name: project }] of data.projects.entries()) {
        const v = ix.filter((x) => x.p === p && x.j === j).length;
        if (v) links.push({ p, j, project, v });
      }
    }
    const crit = data.criteria.map((c, i) => {
      const w = wins.filter((x) => x.c === i);
      return { name: c, effect: w.filter((x) => x.e).length, none: w.filter((x) => !x.e).length };
    });
    const open = data.commitments.filter((c) => c.open);
    const seenBy = new Set(wins.flatMap((w) => w.seen));
    return { since, ix, wins, bySource, active, last, links, crit, open, seenBy };
  }

  function tiles(parent, m) {
    const overdue = m.open.filter((c) => c.due && c.due < today).length;
    const shown = data.audience.filter((p) => m.seenBy.has(p)).length;
    const items = [
      [m.open.length, 'open commitments'],
      [overdue, 'overdue commitments'],
      [m.wins.filter((w) => !w.e).length, 'wins without effect'],
      [`${shown} of ${data.audience.length}`, 'audience members who saw a win'],
    ];
    parent.append(el('div', { className: 'tiles' }, ...items.map(([n, label]) => el('div', { className: 'tile' }, el('b', { textContent: String(n) }), el('span', { textContent: label })))));
  }

  // 1. Days since the last contact, against the 14 and 30 day thresholds.
  function lastContact(parent, m) {
    const ps = order.filter((p) => m.last[p]).sort((a, b) => m.last[a].localeCompare(m.last[b]));
    const days = ps.map((p) => between(m.last[p], today));
    const band = (d) => (d > 30 ? 'over 30 days' : d > 14 ? 'over 14 days' : 'within 14 days');
    const head = share ? ['Person', 'Relation', 'Last contact', 'Days', 'Threshold'] : ['Person', 'Organization', 'Relation', 'Last contact', 'Days', 'Threshold'];
    const rows = ps.map((p, i) => [name[p], ...(share ? [] : [data.people[p].org ?? '']), data.people[p].relation ?? '', m.last[p], days[i], band(days[i])]);
    const lines = {
      id: 'thresholds',
      afterDatasetsDraw(c) {
        const { ctx, chartArea, scales } = c;
        ctx.save();
        ctx.strokeStyle = css('--fg');
        ctx.setLineDash([4, 4]);
        for (const t of THRESHOLDS) {
          const x = scales.x.getPixelForValue(t);
          ctx.beginPath();
          ctx.moveTo(x, chartArea.top);
          ctx.lineTo(x, chartArea.bottom);
          ctx.stroke();
        }
        ctx.restore();
      },
    };
    view(parent, 'Days since last contact (lines at 14 and 30 days)', head, rows, () => {
      const cfg = bars(ps.map((p) => name[p]), [['Days', days]], true, { plugins: { legend: { display: false } } });
      cfg.data.datasets[0].backgroundColor = days.map((d) => css(d > 30 ? '--bad' : d > 14 ? '--warn' : '--ok'));
      cfg.options.scales.x.suggestedMax = 35;
      cfg.plugins = [lines];
      return cfg;
    }, barHeight(ps.length));
  }

  // 2. Interactions per person, most to least, stacked by source.
  function perPerson(parent, m) {
    const rows = m.active.map((p) => [name[p], ...m.bySource[p], sum(m.bySource[p])]);
    view(parent, 'Interactions per person by source', ['Person', ...SOURCES, 'Total'], rows, () =>
      bars(m.active.map((p) => name[p]), SOURCES.map((s, i) => [s, m.active.map((p) => m.bySource[p][i])])), barHeight(m.active.length));
  }

  // 3. Contact per person per week.
  function weekly(parent, m) {
    const weeks = [];
    // The first whole week, so a partial first column does not look like a drop in contact.
    for (let w = monday(shift(m.since, 6)); w <= today; w = shift(w, 7)) weeks.push(w);
    const ys = m.active.map((p) => name[p]);
    const points = m.active.flatMap((p) => weeks.map((w) => ({ x: w, y: name[p], v: m.ix.filter((x) => x.p === p && x.d >= w && x.d < shift(w, 7)).length })));
    const rows = points.filter((q) => q.v).map((q) => [q.y, q.x, q.v]);
    view(parent, 'Contact per person per week', ['Person', 'Week of', 'Interactions'], rows, () => heat(weeks, ys, points, 'Interactions'), barHeight(ys.length));
  }

  // 4. People by projects.
  function matrix(parent, m) {
    const ps = m.active.filter((p) => m.links.some((l) => l.p === p));
    const js = data.projects.filter((_, j) => m.links.some((l) => l.j === j)).map((x) => x.name);
    const points = ps.flatMap((p) => js.map((project) => ({ x: project, y: name[p], v: m.links.find((l) => l.p === p && l.project === project)?.v ?? 0 })));
    const rows = m.links.map((l) => [name[l.p], l.project, l.v]);
    view(parent, 'People by projects', ['Person', 'Project', 'Interactions'], rows, () => heat(js, ps.map((p) => name[p]), points, 'Interactions'), barHeight(ps.length));
  }

  // 5. The network of people and projects; the edge table lists the same links.
  function graph(parent, m) {
    const title = data.roles ? 'Network of projects and groups' : 'Network of people and projects';
    const sec = el('section', {}, el('h2', { textContent: title }));
    parent.append(sec);
    if (!m.links.length) return sec.append(el('p', { className: 'muted', textContent: 'Nothing in this period.' }));
    const box = el('div', { className: 'graph', role: 'img' });
    box.setAttribute('aria-label', `${title}. The edge table below lists each link.`);
    sec.append(box, table(`${title}: edges`, [who, 'Project', 'Interactions'], m.links.map((l) => [name[l.p], l.project, l.v])));
    const ps = [...new Set(m.links.map((l) => l.p))];
    const js = [...new Set(m.links.map((l) => l.j))];
    const max = Math.max(...m.links.map((l) => l.v));
    const [c1, c2] = palette();
    live.push(
      cytoscape({
        container: box,
        elements: [
          ...ps.map((p) => ({ data: { id: `p${p}`, label: name[p], kind: 'person' } })),
          ...js.map((j) => ({ data: { id: `j${j}`, label: data.projects[j].name, kind: 'project' } })),
          ...m.links.map((l) => ({ data: { id: `e${l.p}-${l.j}`, source: `p${l.p}`, target: `j${l.j}`, w: 1 + (5 * l.v) / max } })),
        ],
        style: [
          { selector: 'node', style: { label: 'data(label)', color: css('--fg'), 'font-size': 11, width: 18, height: 18 } },
          { selector: 'node[kind = "person"]', style: { 'background-color': c1 } },
          { selector: 'node[kind = "project"]', style: { 'background-color': c2, shape: 'round-rectangle' } },
          { selector: 'edge', style: { width: 'data(w)', 'line-color': css('--grid') } },
        ],
        layout: { name: 'cose', animate: false },
        boxSelectionEnabled: false,
      }),
    );
  }

  // 6. Per project: open and overdue tasks of any date, decisions and wins in the period, overdue tasks first.
  function projects(parent, m) {
    const ps = data.projects
      .map((x, j) => ({ ...x, decisions: data.decisions.filter((d) => d.j === j && d.d && d.d >= m.since && d.d <= today).length, wins: m.wins.filter((w) => w.j === j).length }))
      .sort((a, b) => b.overdue - a.overdue);
    const sets = [['Open tasks', 'open'], ['Overdue tasks', 'overdue'], ['Decisions', 'decisions'], ['Wins', 'wins']];
    // A folder project's notes, by their path in its folder; a note's name could be a person's, so the shared view hides them.
    const rows = ps.map((x) => [x.name, x.status ?? '', x.open, x.overdue, x.decisions, x.wins, x.last ?? '', ...(share ? [] : [x.notes.join(', ')])]);
    view(parent, 'Projects by overdue tasks', ['Project', 'Status', 'Open tasks', 'Overdue tasks', 'Decisions', 'Wins', 'Last dated line', ...(share ? [] : ['Notes'])], rows, () =>
      bars(ps.map((x) => x.name), sets.map(([label, k]) => [label, ps.map((x) => x[k])]), true, { scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } }), barHeight(ps.length * 4));
  }

  // 6b. Tasks by state, of any date: to do, doing and done. Doing also counts as open in every other view.
  function taskStates(parent) {
    const states = [['To do', 'open'], ['Doing', 'doing'], ['Done', 'done']];
    const n = (k) => data.tasks.filter((t) => t.state === k).length;
    const rows = data.tasks.length ? states.map(([label, k]) => [label, n(k)]) : [];
    view(parent, 'Tasks by state', ['State', 'Tasks'], rows, () => bars(states.map(([label]) => label), [['Tasks', states.map(([, k]) => n(k))]]), barHeight(3));
  }

  // 6c. The overdue tasks of any project, the longest overdue first.
  function overdue(parent) {
    const title = 'Overdue tasks';
    const sec = el('section', {}, el('h2', { textContent: title }));
    parent.append(sec);
    if (share) return sec.append(el('p', { className: 'muted', textContent: 'The shared view hides task text.' }));
    const rows = data.tasks
      .filter((t) => t.overdue)
      .sort((a, b) => a.due.localeCompare(b.due))
      .map((t) => [t.due, data.projects[t.j].name, t.text, t.state === 'doing' ? 'doing' : 'to do']);
    sec.append(rows.length ? table(`${title}: of any project`, ['Due', 'Project', 'Task', 'State'], rows) : el('p', { className: 'muted', textContent: 'No task is overdue.' }));
  }

  // 7. Open and done tasks per week, as counted by the week's last dashboard run; done counts the ticked lines in the notes.
  function tasks(parent, m) {
    const ws = data.trend.filter((t) => t.w >= monday(m.since));
    // Every week of the period, so a week without a run breaks the line instead of joining its neighbours.
    const weeks = [];
    for (let w = monday(m.since); w <= today; w = shift(w, 7)) weeks.push(w);
    const [c1, c2] = palette();
    const line = (label, k, color) => ({ label, data: weeks.map((w) => ws.find((t) => t.w === w)?.[k] ?? null), borderColor: color, backgroundColor: color });
    view(parent, 'Open and done tasks per week', ['Week of', 'Open tasks', 'Done tasks'], ws.map((t) => [t.w, t.open, t.done]), () => ({
      type: 'line',
      data: { labels: weeks, datasets: [line('Open tasks', 'open', c1), line('Done tasks', 'done', c2)] },
      options: { maintainAspectRatio: false, animation: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    }));
  }

  const critRows = (m) => [...m.crit].sort((a, b) => a.effect + a.none - (b.effect + b.none));

  // 8. Wins per criterion, with and without effect, gaps first.
  function criteria(parent, m) {
    const cs = critRows(m);
    const rows = cs.map((c) => [c.name, c.effect, c.none, c.effect + c.none]);
    view(parent, 'Wins per criterion, gaps first', ['Criterion', 'With effect', 'Without effect', 'Total'], rows, () =>
      bars(cs.map((c) => c.name), [['With effect', cs.map((c) => c.effect)], ['Without effect', cs.map((c) => c.none)]]), barHeight(cs.length));
  }

  // 9. Wins per month by kind; a win without a known kind counts as "none".
  function months(parent, m) {
    const ms = [];
    for (let d = m.since.slice(0, 7); d <= today.slice(0, 7); d = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 7)) ms.push(d);
    const kinds = [...data.kinds, 'none'];
    const count = (mo, k) => m.wins.filter((w) => w.d.startsWith(mo) && (w.k === -1 ? 'none' : data.kinds[w.k]) === k).length;
    const rows = m.wins.length ? ms.map((mo) => [mo, ...kinds.map((k) => count(mo, k))]) : [];
    view(parent, 'Wins per month by kind', ['Month', ...kinds], rows, () => bars(ms, kinds.map((k) => [k, ms.map((mo) => count(mo, k))]), false));
  }

  // 10. Open commitments both ways per person, of any date.
  // The Overview shows the tiles at its top, so its commitments view leaves them out.
  function commitments(parent, m, withTiles = true) {
    if (withTiles) tiles(parent, m);
    const ps = order.filter((p) => m.open.some((c) => c.p === p));
    const n = (p, dir) => m.open.filter((c) => c.p === p && c.dir === dir).length;
    const late = (p) => m.open.filter((c) => c.p === p && c.due && c.due < today).length;
    const rows = ps.map((p) => [name[p], n(p, 'owe'), n(p, 'wait'), late(p)]);
    view(parent, `Open commitments per ${who.toLowerCase()}`, [who, 'I owe', 'I wait for', 'Overdue'], rows, () =>
      bars(ps.map((p) => name[p]), [['I owe', ps.map((p) => n(p, 'owe'))], ['I wait for', ps.map((p) => n(p, 'wait'))]]), barHeight(ps.length));
  }

  // Strengths: criteria with the most wins with effect. Gaps: no win. Below target: wins, but none with an effect yet.
  function review(parent, m) {
    const list = (title, items, none) =>
      parent.append(el('section', {}, el('h2', { textContent: title }), items.length ? el('ul', {}, ...items.map((t) => el('li', { textContent: t }))) : el('p', { className: 'muted', textContent: none })));
    if (!data.criteria.length) return list('Criteria', [], 'goals.md lists no criteria under ## Review criteria, ### Criteria.');
    const strong = m.crit.filter((c) => c.effect).sort((a, b) => b.effect - a.effect).slice(0, 3);
    list('Strengths', strong.map((c) => `${c.name}: wins with effect ${c.effect}`), 'No criterion has a win with effect in this period.');
    list('Gaps', m.crit.filter((c) => !c.effect && !c.none).map((c) => c.name), 'Every criterion has a win in this period.');
    list('Below target', m.crit.filter((c) => !c.effect && c.none).map((c) => `${c.name}: wins ${c.none}, none with effect`), 'No criterion has only wins without effect.');
  }

  // 11. Every decision of a project note, of any date, newest first and undated last, filtered by project.
  function decisions(parent) {
    const title = 'Decisions, newest first';
    const sec = el('section', {}, el('h2', { textContent: title }));
    parent.append(sec);
    if (share) return sec.append(el('p', { className: 'muted', textContent: 'The shared view hides decision text.' }));
    const js = data.projects.map((_, j) => j).filter((j) => data.decisions.some((d) => d.j === j));
    const select = el('select', { id: 'decision-project' }, ...[-1, ...js].map((j) => el('option', { value: String(j), textContent: j < 0 ? 'All projects' : data.projects[j].name, selected: j === state.project })));
    select.addEventListener('change', () => {
      state.project = Number(select.value);
      render('decision-project');
    });
    sec.append(el('label', {}, 'Project ', select));
    const rows = data.decisions.filter((d) => state.project < 0 || d.j === state.project).map((d) => [d.d ?? '', data.projects[d.j].name, d.t, d.s ?? '']);
    sec.append(rows.length ? table(`${title}: of any date`, ['Date', 'Project', 'Decision', 'Status'], rows) : el('p', { className: 'muted', textContent: 'No decision in the project notes.' }));
  }

  // The views that count contact per person, left out in roles mode.
  const personal = [lastContact, perPerson, weekly, matrix];
  const show = (views) => views.filter((f) => !data.roles || !personal.includes(f));
  const TABS = {
    overview: ['Overview', (p, m) => show([tiles, lastContact, perPerson, weekly, matrix, graph, projects, overdue, taskStates, tasks, criteria, months, (q, n) => commitments(q, n, false)]).forEach((f) => f(p, m))],
    review: ['Next review', (p, m) => show([review, criteria, lastContact, perPerson, commitments]).forEach((f) => f(p, m))],
    decisions: ['Decisions', (p) => decisions(p)],
  };

  // Renders the page; focus names the control that keeps the keyboard focus, none on load or a color scheme change.
  function render(focus) {
    live.forEach((x) => x.destroy());
    live = [];
    Chart.defaults.color = css('--fg');
    Chart.defaults.borderColor = css('--grid');
    const tabs = el('div', { role: 'tablist' });
    for (const [id, [label]] of Object.entries(TABS)) {
      const b = el('button', { type: 'button', role: 'tab', textContent: label, id: `tab-${id}` });
      b.setAttribute('aria-selected', String(id === state.tab));
      b.setAttribute('aria-controls', 'panel');
      b.addEventListener('click', () => {
        state.tab = id;
        render(`tab-${id}`);
      });
      tabs.append(b);
    }
    const select = el('select', { id: 'period' }, ...PERIODS.map((d) => el('option', { value: String(d), textContent: `last ${d} days`, selected: d === state.period })));
    select.addEventListener('change', () => {
      state.period = Number(select.value);
      render('period');
    });
    const m = compute();
    const panel = el('main', { id: 'panel', role: 'tabpanel' });
    panel.setAttribute('aria-labelledby', `tab-${state.tab}`);
    document.body.replaceChildren(
      el('header', {}, el('h1', { textContent: 'Second brain dashboard' }), tabs, el('label', {}, 'Period ', select)),
      el('p', { className: 'muted', textContent: `As of ${today}, from ${m.since}.${share ? ' Shared view: people are named by rank.' : ''}` }),
      panel,
    );
    TABS[state.tab][1](panel, m);
    if (focus) document.getElementById(focus).focus({ preventScroll: true });
  }

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());
  render();
})();
