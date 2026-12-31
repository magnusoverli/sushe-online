import { mountDialog } from '../dialog-mount.js';
import { createModal } from '../modal-factory.js';
import { renderConversion } from './conversion.js';
import { renderLibrary } from './library.js';
import { showToast } from '../toast.js';
import {
  audioRequest,
  refreshAudio,
  recordings,
  playAudio,
  stopAudio,
} from './player.js';
import { prepareReview, renderReview, reviewData } from './review.js';
import { progressBar, uploadAudio } from './upload.js';

let uploadingDialog;

export function openAudio(initialAlbum) {
  if (uploadingDialog) {
    uploadingDialog.open();
    return;
  }
  let album = initialAlbum;
  let review;
  let conversionId;
  const dialog = mountDialog({
    id: 'myAudioModal',
    layer: 'top',
    hidden: true,
    panelClass: 'ma-dialog',
    eyebrow: 'My Audio',
    title: 'Recordings',
    body: `<div role="alert" class="dialog-error"></div>
    <div class="ma-tools ma-progress" hidden>
      <p></p>
      <div><span role="status"></span><strong></strong></div>
      ${progressBar('Uploading audio')}
      <footer><small></small><button type="button" class="settings-button">Cancel upload</button></footer>
    </div>
    <section>Loading…</section>`,
    footer:
      '<button type="button" class="btn-modal-cancel" data-close>Close</button>',
  });
  const modal = createModal({
    element: dialog,
    backdrop: dialog,
    dialog: dialog.querySelector('.dialog'),
    onClose() {
      if (uploadingDialog !== modal) dispose();
    },
  });
  modal.open();
  const actions = dialog.querySelector('.dialog-actions');
  const foot = dialog.querySelector('.dialog-foot');
  const heading = dialog.querySelector('#myAudioModalTitle');
  dialog.addEventListener(
    'error',
    (e) => {
      if (e.target.matches?.('.dialog-subject-cover img')) e.target.remove();
    },
    true
  );
  const body = dialog.querySelector('section');
  const alert = dialog.querySelector('[role=alert]');
  const panel = dialog.querySelector('.ma-progress');

  function render(data) {
    const { job } = data;
    review =
      job?.review && prepareReview(job.review, recordings(job.review.albumId));
    if (
      job?.conversion &&
      (job.status === 'processing' || job.id === conversionId)
    ) {
      conversionId = job.id;
      body.className = '';
      renderConversion(
        { body, heading, foot, actions },
        job,
        recordings(job.conversion.albumId)
      );
      return;
    }
    delete body.dataset.job;
    if (review) body.parentElement.scrollTop = 0;
    heading.textContent = review
      ? 'Review tracks'
      : album
        ? 'Audio files'
        : 'Recordings';
    foot.classList.toggle('hidden', !review && !album);
    body.className = review ? '' : 'ma-tools';
    if (review) {
      actions.innerHTML =
        '<button type="button" class="btn-modal-cancel" data-cancel>Discard</button><button type="submit" form="ma-review" class="btn-primary">Confirm and convert</button>';
      body.innerHTML = renderReview(review);
      return;
    }
    if (album)
      actions.innerHTML = `<button class="btn-modal-cancel" data-library>All recordings</button>
      ${recordings(album.album_id).length ? '<button class="btn-primary" data-play>Play in SuShe</button>' : ''}`;
    body.innerHTML = renderLibrary(data, album);
    setupFileInput(job);
  }

  function setupFileInput(job) {
    const input = body.querySelector('input[type=file]');
    if (input) {
      input.disabled = [
        'preparing',
        'uploading',
        'reading',
        'processing',
      ].includes(job?.status);
      input.onchange = () => upload(input.files);
      const drop = input.parentElement;
      drop.ondragover = (e) => e.preventDefault();
      drop.ondrop = (e) => {
        e.preventDefault();
        if (!input.disabled) upload(e.dataTransfer.files);
      };
    }
  }

  async function run(action) {
    alert.textContent = '';
    actions.inert = body.inert = true;
    try {
      await action();
      render(await refreshAudio());
    } catch (err) {
      alert.textContent = err.message;
    } finally {
      actions.inert = body.inert = false;
    }
  }

  async function upload(files) {
    if (!files.length || uploadingDialog) return;
    uploadingDialog = modal;
    alert.textContent = '';
    panel.querySelector('p').textContent = album.artist + ' · ' + album.album;
    body.hidden = true;
    foot.classList.add('hidden');
    try {
      const preview = await uploadAudio(album.album_id, files, panel);
      if (modal.isOpen()) render({ job: { review: preview } });
      else showToast('Your tracks are ready to review in My Audio', 'success');
    } catch (err) {
      foot.classList.remove('hidden');
      body.querySelector('input[type=file]').value = '';
      if (err.name === 'AbortError') return;
      if (modal.isOpen()) alert.textContent = err.message;
      else showToast(err.message, 'error');
    } finally {
      uploadingDialog = null;
      body.hidden = false;
      if (!modal.isOpen()) dispose();
    }
  }

  dialog.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'ma-settings')
      run(() =>
        audioRequest('/settings', 'PUT', {
          quota: form.elements.quota.valueAsNumber,
        })
      );
    else
      run(async () => {
        await audioRequest(
          '/uploads/' + review.id,
          'POST',
          reviewData(form, review.order)
        );
        conversionId = review.id;
        review = null;
      });
  };

  dialog.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    if ('files' in d) {
      const show = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(show));
      button.form.classList.toggle('ma-show-files', show);
    }
    if ('close' in d) modal.close();
    if (
      d.discardUpload &&
      window.confirm(
        'Discard the unfinished upload, including any transfer in another tab?'
      )
    )
      run(() => audioRequest('/uploads/' + d.discardUpload, 'DELETE'));
    if ('cancel' in d)
      run(() => audioRequest('/uploads/' + review.id, 'DELETE'));
    if ('library' in d)
      run(() => {
        album = null;
      });
    if (d.album)
      run(() => {
        album = recordings(d.album)[0];
      });
    if ('play' in d || d.track) {
      playAudio(d.play || album.album_id, null, d.track);
      modal.close();
    }
    if (
      d.remove &&
      window.confirm('Delete this private recording from My Audio?')
    ) {
      stopAudio();
      run(() => audioRequest('/tracks/' + d.remove, 'DELETE'));
    }
  };
  const update = (e) => {
    if (
      !body.hidden &&
      !body.inert &&
      !review &&
      !body.querySelector('input:focus')
    )
      render(e.detail);
  };
  document.addEventListener('my-audio-change', update);
  function dispose() {
    document.removeEventListener('my-audio-change', update);
    modal.destroy();
  }
  run(() => {});
}
