import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { marked } from 'marked'

function markdown(): Plugin {
  return {
    name: 'markdown',
    transform(src, id) {
      if (!id.endsWith('.md')) return
      const html = marked.parse(src, { async: false })
      const match = /^<h1>(.*?)<\/h1>\n?/.exec(html)
      const title = match ? match[1] : ''
      const body = match ? html.slice(match[0].length) : html
      return {
        code: `export const title = ${JSON.stringify(title)};\nexport const html = ${JSON.stringify(body)};\n`,
        map: null,
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [markdown(), react()],
  worker: { format: 'es' },
})
