function initializeCedulaInputs() {
    // Attach numeric-only behavior to all inputs with class 'documento-input'
    const inputs = document.querySelectorAll('.documento-input');
    inputs.forEach((input) => {
        input.setAttribute('maxlength', '8');
        // Only allow numbers while typing
        input.addEventListener('input', function(e) {
            this.value = this.value.replace(/[^0-9]/g, '');
        });
        // Prevent non-numeric paste
        input.addEventListener('paste', function(e) {
            e.preventDefault();
            const pastedText = (e.clipboardData || window.clipboardData).getData('text');
            this.value = pastedText.replace(/[^0-9]/g, '');
        });
        // store full value with V- prefix if needed
        input.addEventListener('blur', function() {
            if (this.value && this.value.length > 0) {
                this.setAttribute('data-full-value', 'V-' + this.value);
            }
        });
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initializeCedulaInputs();
});
