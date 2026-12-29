/* eslint-env browser */
// Keep a single native control for autofill, keyboard navigation and form validation.
const code = document.querySelector('#code');
if (code) {
  const slots = document.querySelectorAll('.digits span');
  function paintCode() {
    slots.forEach((slot, index) => {
      slot.textContent = code.value[index] || '';
      slot.classList.toggle('active', index === Math.min(code.selectionStart, 5));
      slot.classList.toggle(
        'selected',
        index >= code.selectionStart && index < code.selectionEnd,
      );
    });
  }

  code.addEventListener('paste', (event) => {
    const digits = event.clipboardData.getData('text').replace(/[\s-]/g, '');
    if (/^\d{6}$/.test(digits)) {
      event.preventDefault();
      code.value = digits;
      paintCode();
    }
  });
  code.addEventListener('input', () => {
    if (/\D/.test(code.value)) code.value = code.value.replace(/\D/g, '');
    paintCode();
  });
  document.addEventListener('selectionchange', paintCode);
  window.addEventListener('pageshow', paintCode);
  paintCode();
  code.parentElement.classList.add('segmented');
}
