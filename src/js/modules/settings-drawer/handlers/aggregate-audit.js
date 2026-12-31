import { renderAuditResults } from '../renderers/admin-metrics.js';

export function createAggregateAudit({
  apiCall,
  showToast,
  showConfirmation,
  createSettingsModalBase,
  categoryData,
  loadCategoryData,
}) {
  async function handleAuditAggregateList(year) {
    try {
      const [auditResponse, diagnosticResponse] = await Promise.all([
        apiCall(`/api/admin/aggregate-audit/${year}`),
        apiCall(`/api/admin/aggregate-audit/${year}/diagnose`),
      ]);

      if (!auditResponse) {
        showToast('Failed to run audit', 'error');
        return;
      }

      showAuditResultsModal(year, auditResponse, diagnosticResponse);
    } catch (error) {
      console.error('Error auditing aggregate list:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to run audit';
      showToast(errorMsg, 'error');
    }
  }

  function showAuditResultsModal(year, auditData, diagnosticData = null) {
    const { summary, duplicates } = auditData;
    const hasDuplicates = duplicates && duplicates.length > 0;

    const { modal, close } = createSettingsModalBase({
      id: `audit-modal-${year}`,
      eyebrow: `Data audit · ${year}`,
      size: 'lg',
      title: 'Audit results',
      bodyHtml: renderAuditResults(year, auditData, diagnosticData),
      footerHtml: `
          <button id="closeAuditBtn-${year}" class="btn-modal-cancel">Close</button>
          ${
            hasDuplicates && summary.totalChangesNeeded > 0
              ? `
          <button id="previewFixBtn-${year}" class="btn-secondary">Preview fix</button>
          <button id="applyFixBtn-${year}" class="btn-danger">Apply fix</button>
          `
              : ''
          }`,
      maxWidth: '700px',
      maxHeight: '80vh',
      appendToBody: true,
    });

    const closeAuditBtn = modal.querySelector(`#closeAuditBtn-${year}`);
    const previewFixBtn = modal.querySelector(`#previewFixBtn-${year}`);
    const applyFixBtn = modal.querySelector(`#applyFixBtn-${year}`);

    closeAuditBtn?.addEventListener('click', close);

    previewFixBtn?.addEventListener('click', () =>
      previewFix(year, previewFixBtn)
    );
    applyFixBtn?.addEventListener('click', () =>
      applyFix(year, applyFixBtn, close)
    );
  }

  async function previewFix(year, previewFixBtn) {
    try {
      previewFixBtn.disabled = true;
      previewFixBtn.innerHTML =
        '<i class="fas fa-spinner fa-spin mr-2"></i>Loading...';

      const preview = await apiCall(
        `/api/admin/aggregate-audit/${year}/preview`
      );

      if (preview.changesRequired) {
        showToast(
          `${preview.totalChanges} entries across ${preview.changes.length} albums would be normalized`,
          'info'
        );
      } else {
        showToast('No changes needed', 'success');
      }
    } catch (error) {
      console.error('Error previewing fix:', error);
      showToast('Failed to preview fix', 'error');
    } finally {
      previewFixBtn.disabled = false;
      previewFixBtn.textContent = 'Preview fix';
    }
  }

  async function applyFix(year, applyFixBtn, close) {
    const confirmed = await showConfirmation(
      'Apply data fix',
      `Apply data integrity fix for ${year}?`,
      'This will normalize album IDs to their canonical values. This action cannot be undone.',
      'Apply fix'
    );

    if (!confirmed) return;

    try {
      applyFixBtn.disabled = true;
      applyFixBtn.innerHTML =
        '<i class="fas fa-spinner fa-spin mr-2"></i>Applying...';

      const result = await apiCall(`/api/admin/aggregate-audit/${year}/fix`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });

      if (result.success) {
        showToast(
          `Applied ${result.changesApplied} changes successfully`,
          'success'
        );
        close();

        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error applying fix:', error);
      showToast('Failed to apply fix', 'error');
    } finally {
      applyFixBtn.disabled = false;
      applyFixBtn.textContent = 'Apply fix';
    }
  }

  return handleAuditAggregateList;
}
