import { getDeviceIcon } from '../../utils/device-icons.js';
import { getCurrentUser } from '../app-state.js';
import { showToast } from '../toast.js';
import { openOutputDialog } from './output-dialog.js';
import { createAudioOutputs } from './outputs.js';

function outputButton(name, select, selected) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'device-item w-full flex items-center gap-3 text-left';
  button.title = name;
  if (selected !== undefined) {
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('bg-gray-700', selected);
  }
  const icon = document.createElement('i');
  icon.className =
    selected === undefined ? 'fas fa-plus' : getDeviceIcon('speaker');
  icon.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'text-sm text-white truncate flex-1';
  label.textContent = name;
  button.append(icon, label);
  button.addEventListener('click', select);
  return button;
}

const DISCOVERY_HINTS = {
  prompt: 'Or choose a speaker in your system sound settings.',
  pending: 'Waiting for microphone permission…',
  denied:
    'Microphone access is blocked. Check site settings or choose a speaker in your system sound settings.',
  unavailable:
    'Discovery needs an available microphone. Choose a speaker in your system sound settings.',
};

function outputHint(state) {
  const hint = document.createElement('p');
  hint.className = 'px-3 py-2 text-xs text-faint';
  hint.setAttribute('role', 'status');
  hint.textContent =
    DISCOVERY_HINTS[state] ??
    'Your browser only shows the default output. Choose a speaker in your system sound settings.';
  return hint;
}

export function createOutputMenu(elements, audio) {
  const {
    container,
    currentDevice,
    deviceBtn,
    deviceDropdown,
    deviceList,
    deviceName,
  } = elements;
  let dialog;
  const heading = deviceDropdown.querySelector('.g-popover-head');
  const original = {
    heading: heading.textContent,
    name: deviceName.textContent,
    title: deviceBtn.title,
  };

  function dismiss() {
    deviceDropdown.classList.add('hidden');
    deviceBtn.setAttribute('aria-expanded', 'false');
  }

  function closeMenu() {
    dismiss();
    deviceBtn.focus({ preventScroll: true });
  }

  function select(target) {
    closeMenu();
    outputs.change(target);
  }

  function discover() {
    closeMenu();
    dialog = openOutputDialog(() => {
      outputs.discover();
      showMenu();
    });
  }

  function render({ choices, active, canPick, busy, discovery }) {
    deviceName.textContent = active.name;
    deviceBtn.title = 'Audio output · ' + active.name;
    deviceBtn.setAttribute('aria-label', deviceBtn.title);
    deviceBtn.setAttribute('aria-disabled', String(busy));
    const items = choices.map((item) =>
      outputButton(item.name, () => select(item), active.id === item.id)
    );
    if (canPick) {
      items.push(outputButton('Choose another output…', () => select()));
    } else if (choices.length === 1) {
      if (discovery === 'prompt') {
        items.push(outputButton('Find more audio outputs…', discover));
      }
      items.push(outputHint(discovery));
    }
    const hadFocus = deviceList.contains(document.activeElement);
    deviceList.replaceChildren(...items);
    if (hadFocus) deviceBtn.focus({ preventScroll: true });
  }

  function toggle() {
    if (deviceBtn.getAttribute('aria-disabled') === 'true') return;
    if (!deviceDropdown.classList.contains('hidden')) return dismiss();
    showMenu();
    outputs.refresh();
  }

  function showMenu() {
    deviceDropdown.classList.remove('hidden');
    deviceBtn.setAttribute('aria-expanded', 'true');
  }

  function escape(event) {
    if (event.key !== 'Escape' || deviceDropdown.classList.contains('hidden'))
      return;
    event.stopPropagation();
    closeMenu();
  }

  const outputs = createAudioOutputs({
    audio,
    userId: getCurrentUser()?._id,
    render,
    notify: showToast,
  });
  if (!outputs) return;
  heading.textContent = 'Audio output';
  container.classList.add('has-audio-outputs');
  currentDevice.addEventListener('keydown', escape);
  return {
    ready: outputs.ready,
    toggle,
    dismiss,
    destroy() {
      dialog?.close();
      outputs.destroy();
      currentDevice.removeEventListener('keydown', escape);
      dismiss();
      container.classList.remove('has-audio-outputs');
      heading.textContent = original.heading;
      deviceName.textContent = original.name;
      deviceBtn.title = original.title;
      deviceBtn.removeAttribute('aria-disabled');
      deviceBtn.removeAttribute('aria-label');
      deviceList.replaceChildren();
    },
  };
}
