import { createMiniplayerView } from '../miniplayer-view.js';
import { bindMiniplayer } from '../miniplayer-controls.js';
import { showToast } from '../toast.js';
import { audioCover } from './album.js';

export function createAudioTransport(close) {
  const view = createMiniplayerView();
  const { elements } = view;
  const footer = elements.container;
  const audio = document.createElement('audio');
  const originalLabel = footer.getAttribute('aria-label');
  let queue = [];
  let index = 0;
  let seeking = false;
  let volumeBeforeMute = 1;

  function duration() {
    return Number.isFinite(audio.duration)
      ? audio.duration * 1000
      : queue[index]?.duration_ms || 0;
  }

  function report() {
    const track = audio.ended ? null : queue[index];
    const isPlaying = !!track && !audio.paused;
    view.updatePlayPauseIcon(isPlaying);
    const detail = {
      localAlbumId: track?.album_id,
      albumName: track?.album,
      artistName: track?.artist,
      trackId: track?.id,
      trackName: track?.title,
      isPlaying,
      hasPlayback: !!track,
    };
    window.dispatchEvent(
      new CustomEvent('spotify-playback-change', { detail })
    );
  }

  function resume() {
    audio.play().catch((err) => {
      if (!queue.length || err.name === 'AbortError') return;
      if (err.name === 'NotAllowedError')
        showToast('Press play to start My Audio', 'info');
      else showToast('Unable to play recording', 'error');
      report();
    });
  }

  function start(position) {
    const track = queue[position];
    if (!track) return;
    index = position;
    elements.prevBtn.disabled = index === 0;
    elements.nextBtn.disabled = index === queue.length - 1;
    view.updateTrackInfo(
      {
        id: track.id,
        name: track.title,
        artists: [{ name: track.artist }],
        album: { images: [{ url: audioCover(track.album_id) }] },
      },
      true
    );
    audio.src = '/api/my-audio/tracks/' + track.id;
    view.updateProgress(0, track.duration_ms);
    resume();
    report();
  }

  function volume(percent) {
    audio.volume = percent / 100;
    if (percent) volumeBeforeMute = audio.volume;
    elements.volumeSlider.value = String(percent);
    view.updateVolumeIcon(percent);
  }

  const unbind = bindMiniplayer(elements, {
    active: () => !!queue.length,
    toggle: () => (audio.paused ? resume() : audio.pause()),
    previous: () => start(index - 1),
    next: () => start(index + 1),
    duration,
    seek: (ms) => {
      audio.currentTime = ms / 1000;
    },
    seeking: (value) => {
      seeking = value;
    },
    volume,
    mute: () => volume(audio.volume ? 0 : volumeBeforeMute * 100),
    close,
  });
  audio.onpause = audio.onplay = report;
  audio.ontimeupdate = () => {
    if (!seeking) view.updateProgress(audio.currentTime * 1000, duration());
  };
  audio.onended = () => {
    if (index < queue.length - 1) start(index + 1);
    else report();
  };
  window.dispatchEvent(new CustomEvent('local-playback-start'));
  document.getElementById('tidalWidget')?.classList.add('hidden');
  footer.append(audio);
  footer.classList.add('my-audio-player');
  footer.classList.remove('hidden');
  footer.setAttribute('aria-label', 'My Audio');
  document.body.classList.add('with-my-audio');
  view.showState('active');
  view.updateVolumeControlVisibility();
  volume(100);

  function destroy() {
    unbind();
    queue = [];
    audio.onpause = audio.onplay = audio.onended = audio.ontimeupdate = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio.remove();
    report();
    view.destroy();
    elements.prevBtn.disabled = elements.nextBtn.disabled = false;
    footer.classList.remove('my-audio-player');
    footer.classList.add('hidden');
    footer.setAttribute('aria-label', originalLabel);
    document.body.classList.remove('with-my-audio');
    window.dispatchEvent(new CustomEvent('local-playback-stop'));
  }

  return {
    play(tracks, selected) {
      queue = tracks;
      start(queue.indexOf(selected));
    },
    destroy,
  };
}
