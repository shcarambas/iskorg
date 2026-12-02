import { openEditOverallBudgetModal, openNewExpenseModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  appState,
  canAccessBudgets,
  escapeHtml,
  formatPeso,
  getCurrentUser,
  getDepartment,
  getEvent,
  getMember
} from '../state.js';

export function renderBudgets() {
  const user = getCurrentUser();
  const data = appState.data;

  if (!canAccessBudgets(user)) {
    return `
      <div class="card card-body locked-card" style="text-align:center;padding:48px 24px;">
        <div style="width:52px;height:52px;margin:0 auto 14px;border-radius:12px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;">
          ${icon('lock', 24)}
        </div>
        <h2 class="text-lg font-bold" style="margin:0 0 6px;">Access Restricted: Organization Budgets &amp; Funds</h2>
        <p class="text-sm text-secondary" style="max-width:480px;margin:0 auto;">
          Access to organization funds, overall budget figures, and expense ledgers is restricted exclusively to <strong>Finance</strong> and the <strong>President</strong>.
        </p>
      </div>
    `;
  }

  const overallBudget = Number(data.organization?.overallBudget ?? data.departments.reduce((s, d) => s + (d.allocatedBudget || 0), 0));
  const totalSpent = data.expenses.reduce((s, e) => s + e.amount, 0);
  const remaining = overallBudget - totalSpent;
  const pct = overallBudget > 0 ? Math.min(100, Math.round((totalSpent / overallBudget) * 100)) : 0;

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Organization Budget, Funds &amp; Expense Ledger</h1>
        <div class="text-xs text-muted">Overall organization treasury and official receipt logs — accessible only to Finance &amp; President</div>
      </div>
      <div class="flex items-center gap-2" style="flex-wrap:wrap;">
        <button class="btn btn-sm" id="btn-edit-overall-budget">${icon('wallet', 14)} Edit Overall Budget</button>
        <button class="btn btn-primary btn-sm" id="btn-new-expense">${icon('plus', 14)} Log Expense / Reimbursement</button>
      </div>
    </div>

    <div class="grid-3 mb-6">
      <div class="card card-body">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Overall Organization Budget</span>
          <span class="badge badge-accent">${escapeHtml(data.organization?.academicYear || 'Current AY')}</span>
        </div>
        <div class="text-2xl font-bold tabular">${formatPeso(overallBudget)}</div>
        <div class="text-xs text-muted mt-2">Total approved funds for ${escapeHtml(data.organization?.name || 'the organization')}</div>
      </div>

      <div class="card card-body">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Total Funds Utilized</span>
          <span class="badge badge-accent">${pct}% used</span>
        </div>
        <div class="text-2xl font-bold tabular">${formatPeso(totalSpent)}</div>
        <div class="progress-track mt-2">
          <div class="progress-seg-prog" style="width:${pct}%"></div>
        </div>
        <div class="text-xs text-muted mt-2">${data.expenses.length} recorded transactions</div>
      </div>

      <div class="card card-body">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Remaining Organization Funds</span>
          <span class="badge ${remaining < 0 ? 'badge-danger' : 'badge-success'}">${remaining < 0 ? 'Over Budget' : 'Available'}</span>
        </div>
        <div class="text-2xl font-bold tabular" style="${remaining < 0 ? 'color:var(--danger);' : ''}">${formatPeso(remaining)}</div>
        <div class="text-xs text-muted mt-2">Balance after logged expenses &amp; reimbursements</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="text-base font-bold" style="margin:0;">Expense Ledger &amp; Reimbursements</h3>
          <div class="text-xs text-muted">Full organization expense log</div>
        </div>
        <span class="badge">${data.expenses.length} entries</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Date &amp; OR</th>
              <th>Description</th>
              <th>Department</th>
              <th>Event</th>
              <th>Submitted By</th>
              <th>Amount</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${data.expenses.map((e) => {
              const dept = getDepartment(e.departmentId);
              const ev = getEvent(e.eventId);
              const submitter = getMember(e.submittedById);
              const statusCls = e.status === 'Liquidated' ? 'badge-success' : 'badge-warning';
              return `
                <tr>
                  <td>
                    <div class="tabular font-medium">${escapeHtml(e.date)}</div>
                    <div class="text-xs mono text-muted">${escapeHtml(e.receiptRef)}</div>
                  </td>
                  <td>
                    <div class="font-semibold">${escapeHtml(e.description)}</div>
                    <div class="text-xs text-muted">${escapeHtml(e.category)}</div>
                  </td>
                  <td><span class="badge">${escapeHtml(dept?.shortName || '')}</span></td>
                  <td class="text-xs">${escapeHtml(ev?.title || '')}</td>
                  <td class="text-xs">${escapeHtml(submitter?.name || '')}</td>
                  <td class="tabular font-bold">${formatPeso(e.amount)}</td>
                  <td><span class="badge ${statusCls}">${escapeHtml(e.status)}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindBudgetsEvents() {
  document.getElementById('btn-new-expense')?.addEventListener('click', openNewExpenseModal);
  document.getElementById('btn-edit-overall-budget')?.addEventListener('click', openEditOverallBudgetModal);
}
