/**
 * Tests for recommendation-actions.js utility module
 */

const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

let editRecommendationReasoning, removeRecommendation;

function mountReasoningModal(t) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(
        id,
        Object.assign(new globalThis.EventTarget(), {
          classList: { add() {}, remove() {} },
          setAttribute() {},
          replaceChildren() {},
          focus() {},
        })
      );
    }
    return elements.get(id);
  };
  const originalDocument = global.document;
  global.document = Object.assign(new globalThis.EventTarget(), {
    getElementById: element,
    createElement: () => ({}),
    body: { style: {} },
  });
  t.after(() => {
    if (originalDocument === undefined) delete global.document;
    else global.document = originalDocument;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  element('reasoningText').maxLength = 300;
  return element;
}

describe('recommendation-actions', async () => {
  const mod = await import('../src/js/utils/recommendation-actions.js');
  editRecommendationReasoning = mod.editRecommendationReasoning;
  removeRecommendation = mod.removeRecommendation;

  const sampleRec = {
    album: 'OK Computer',
    artist: 'Radiohead',
    album_id: 'radiohead::ok computer::1997',
    reasoning: 'A classic album',
  };
  const year = 2024;

  describe('editRecommendationReasoning', () => {
    it('should call API and show success toast when reasoning is updated', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowReasoningModal = mock.fn(() =>
        Promise.resolve('New reasoning')
      );
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await editRecommendationReasoning(
        sampleRec,
        year,
        mockApiCall,
        mockShowReasoningModal,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 1);
      assert.strictEqual(mockShowToast.mock.calls.length, 1);
      assert.strictEqual(
        mockShowToast.mock.calls[0].arguments[0],
        'Reasoning updated'
      );
      assert.strictEqual(mockSelectRecs.mock.calls.length, 1);
    });

    it('should not call API when modal returns null', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowReasoningModal = mock.fn(() => Promise.resolve(null));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await editRecommendationReasoning(
        sampleRec,
        year,
        mockApiCall,
        mockShowReasoningModal,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 0);
    });

    it('should show error toast when API call fails', async () => {
      const mockApiCall = mock.fn(() => Promise.reject(new Error('API error')));
      const mockShowReasoningModal = mock.fn(() =>
        Promise.resolve('New reasoning')
      );
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await editRecommendationReasoning(
        sampleRec,
        year,
        mockApiCall,
        mockShowReasoningModal,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockShowToast.mock.calls.length, 1);
      assert.strictEqual(
        mockShowToast.mock.calls[0].arguments[0],
        'Failed to update reasoning'
      );
    });

    it('should not call API when modal returns undefined', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowReasoningModal = mock.fn(() => Promise.resolve(undefined));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await editRecommendationReasoning(
        sampleRec,
        year,
        mockApiCall,
        mockShowReasoningModal,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 0);
    });

    it('should call API with empty string reasoning', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowReasoningModal = mock.fn(() => Promise.resolve(''));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await editRecommendationReasoning(
        sampleRec,
        year,
        mockApiCall,
        mockShowReasoningModal,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 1);
      const apiBody = JSON.parse(mockApiCall.mock.calls[0].arguments[1].body);
      assert.strictEqual(apiBody.reasoning, '');
    });

    it('opens a blank recommendation and prefills the same dialog for edits', async (t) => {
      const { showReasoningModal } =
        await import('../src/js/modules/modals.js');
      const { createRecommendations } =
        await import('../src/js/modules/recommendations.js');
      const element = mountReasoningModal(t);
      const apiCall = mock.fn(async () => ({}));
      const selectRecommendations = mock.fn();
      const recommendations = createRecommendations({
        apiCall,
        showReasoningModal,
        showToast: mock.fn(),
      });
      const textarea = element('reasoningText');
      const submit = element('reasoningSubmitBtn');
      const adding = recommendations.recommendAlbum(sampleRec, year);
      assert.strictEqual(textarea.value, '');
      assert.strictEqual(submit.textContent, 'Recommend');
      element('reasoningCancelBtn').dispatchEvent(
        new globalThis.Event('click')
      );
      await adding;
      assert.strictEqual(apiCall.mock.callCount(), 0);

      const editing = editRecommendationReasoning(
        sampleRec,
        year,
        apiCall,
        showReasoningModal,
        mock.fn(),
        selectRecommendations
      );

      assert.strictEqual(textarea.value, sampleRec.reasoning);
      assert.strictEqual(submit.textContent, 'Save');
      textarea.value = '  Revised  ';
      submit.dispatchEvent(new globalThis.Event('click'));
      await editing;
      assert.deepStrictEqual(apiCall.mock.calls[0].arguments, [
        `/api/recommendations/${year}/${encodeURIComponent(sampleRec.album_id)}/reasoning`,
        { method: 'PATCH', body: JSON.stringify({ reasoning: 'Revised' }) },
      ]);
      assert.deepStrictEqual(selectRecommendations.mock.calls[0].arguments, [
        year,
      ]);
    });
  });

  describe('removeRecommendation', () => {
    it('should call API and show success toast when confirmed', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowConfirmation = mock.fn(() => Promise.resolve(true));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await removeRecommendation(
        sampleRec,
        year,
        mockApiCall,
        mockShowConfirmation,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 1);
      assert.strictEqual(mockShowToast.mock.calls.length, 1);
      assert.strictEqual(
        mockShowToast.mock.calls[0].arguments[0],
        'Recommendation removed'
      );
      assert.strictEqual(mockSelectRecs.mock.calls.length, 1);
    });

    it('should not call API when confirmation is cancelled', async () => {
      const mockApiCall = mock.fn(() => Promise.resolve());
      const mockShowConfirmation = mock.fn(() => Promise.resolve(false));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await removeRecommendation(
        sampleRec,
        year,
        mockApiCall,
        mockShowConfirmation,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockApiCall.mock.calls.length, 0);
    });

    it('should show error toast when API call fails', async () => {
      const mockApiCall = mock.fn(() => Promise.reject(new Error('API error')));
      const mockShowConfirmation = mock.fn(() => Promise.resolve(true));
      const mockShowToast = mock.fn();
      const mockSelectRecs = mock.fn();

      await removeRecommendation(
        sampleRec,
        year,
        mockApiCall,
        mockShowConfirmation,
        mockShowToast,
        mockSelectRecs
      );

      assert.strictEqual(mockShowToast.mock.calls.length, 1);
      assert.strictEqual(
        mockShowToast.mock.calls[0].arguments[0],
        'Failed to remove recommendation'
      );
    });

    it('should pass correct confirmation message', async () => {
      const mockShowConfirmation = mock.fn(() => Promise.resolve(false));

      await removeRecommendation(
        sampleRec,
        year,
        mock.fn(),
        mockShowConfirmation,
        mock.fn(),
        mock.fn()
      );

      const args = mockShowConfirmation.mock.calls[0].arguments;
      assert.strictEqual(args[0], 'Remove Recommendation');
      assert.ok(args[1].includes('OK Computer'));
      assert.ok(args[1].includes('Radiohead'));
    });
  });
});
