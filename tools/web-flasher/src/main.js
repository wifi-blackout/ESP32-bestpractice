// Entry point: port selection, tabs, and wiring of the four tabs.

import { $, toast } from './dom.js';
import { PortManager, describePort, hasWebSerial, hasWebUsb } from './port.js';
import { initConsole } from './ui-console.js';
import { initFlash } from './ui-flash.js';
import { initDevice } from './ui-device.js';
import { initWifi } from './ui-wifi.js';

const port = new PortManager();
const con = initConsole(port);
const flash = initFlash(port, con);
initDevice(flash);
initWifi(port);

// ---------- tabs ----------
const tabs = [...document.querySelectorAll('#tabs button')];
function showTab(name, focus = false) {
  for (const b of tabs) {
    const on = b.dataset.tab === name;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    $('tab-' + b.dataset.tab).hidden = !on;
    if (on && focus) b.focus();
  }
}
for (const [i, b] of tabs.entries()) {
  b.addEventListener('click', () => showTab(b.dataset.tab));
  b.addEventListener('keydown', (e) => {
    let to = null;
    if (e.key === 'ArrowRight') to = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') to = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tabs.length - 1;
    if (to === null) return;
    e.preventDefault();
    showTab(tabs[to].dataset.tab, true);
  });
}
showTab('console');

// ---------- port ----------
function showState() {
  const pill = $('portState');
  const name = port.port ? describePort(port.info) : '';
  const text = {
    none: 'no port',
    closed: `${name} · closed`,
    console: `${name} · console ${port.baud}`,
    busy: `${name} · bootloader`,
    lost: `${name} · lost, plug it back in or choose the port`,
  }[port.state];
  pill.textContent = text;
  pill.className = 'pill ' + ({ console: 'ok', busy: 'busy', lost: 'err' }[port.state] || '');
}
port.addEventListener('state', showState);

$('choosePort').addEventListener('click', async () => {
  if (flash.session) return toast('Leave the bootloader session first (Reset to firmware).', true);
  if (flash.working || port.state === 'busy') return toast('Wait for the current operation to finish.', true);
  try {
    await port.choose();
  } catch (e) {
    if (e.name !== 'NotFoundError') toast('Could not use that port: ' + e.message, true);
    return;
  }
  await con.connect();
});

const banner = $('banner');
if (!hasWebSerial && !hasWebUsb) {
  banner.textContent = 'This browser cannot reach serial devices. Use Chrome, Edge or Opera on a computer, or Chrome on Android.';
  banner.hidden = false;
  $('choosePort').disabled = true;
} else if (!hasWebSerial) {
  banner.textContent = 'Web Serial is not available here, so the tool will talk to USB adapters directly through WebUSB. This path is experimental.';
  banner.hidden = false;
} else {
  // a single previously granted port can be reused without the chooser
  port.knownPorts().then(async (ports) => {
    if (ports.length === 1 && port.state === 'none') await port.use(ports[0]);
  });
}

$('about').textContent = 'Build __BUILD__ · flashing by esptool-js __ESPTOOL__ (Apache-2.0). Licences of the bundled code are at the end of this file.';
showState();
