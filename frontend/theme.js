// Run before the first paint, including on a direct link to a locked letter.
(() => {
  const key = 'mark.theme'
  const preferred = window.matchMedia('(prefers-color-scheme: dark)')
  const tint = document.querySelector('meta[name="theme-color"]')
  let mode = 'auto'
  let buttons = []
  function render(value) {
    mode = value === 'dark' || value === 'light' ? value : 'auto'
    const dark = mode === 'dark' || (mode === 'auto' && preferred.matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    tint.content = dark ? '#171c25' : '#fdfaf3'
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
    }
  }
  function sync() {
    // Disabled browser storage should never prevent reading a letter.
    try { render(localStorage.getItem(key)) } catch { render(mode) }
  }
  sync()
  document.addEventListener('DOMContentLoaded', () => {
    buttons = document.querySelectorAll('.themes button')
    for (const button of buttons) {
      button.addEventListener('click', () => {
        render(button.dataset.mode)
        try {
          if (mode === 'auto') localStorage.removeItem(key)
          else localStorage.setItem(key, mode)
        } catch { /* Keep this tab's selection for the session. */ }
      })
    }
    render(mode)
  })
  preferred.addEventListener('change', () => render(mode))
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) sync()
  })
})()
