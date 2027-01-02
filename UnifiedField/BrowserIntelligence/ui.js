export function attachUI() {
  const form = document.querySelector('#hf-prompt-form');
  const input = document.querySelector('#hf-prompt');
  const output = document.querySelector('#hf-output');
  const status = document.querySelector('#hf-status');
  if (!form || !input || !output || !status) return;

  const renderReadiness = state => {
    status.textContent = [
      'Shell ' + state.shell,
      'UI ' + state.ui,
      'Network ' + state.network,
      'Coordinator ' + state.coordinator,
      'Intelligence ' + state.intelligence
    ].join(' · ');
  };
  renderReadiness(window.HeavenzFire.getState());
  window.addEventListener('hf:readiness', event => renderReadiness(event.detail));
  window.addEventListener('hf:inference', event => {
    const message = event.detail;
    if (message.type === 'CHUNK') output.textContent += message.text;
    if (message.type === 'COMPLETE') status.textContent += ' · Complete';
    if (message.type === 'ERROR') status.textContent += ' · ' + message.error;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    output.textContent = '';
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await window.HeavenzFire.startInference(input.value);
    } catch (error) {
      status.textContent = 'Inference unavailable · ' + String(error.message || error);
    } finally {
      button.disabled = false;
    }
  });
}
