import { defineConfig } from 'vite'
import { lanSignalPlugin } from './vite-plugins/lanSignalPlugin'
import { audioLibraryPlugin } from './vite-plugins/audioLibraryPlugin'
export default defineConfig({
  server: { host: true, port: 5173 },
  preview: { host: true, port: 5173 },
  plugins: [lanSignalPlugin(), audioLibraryPlugin()],
  optimizeDeps: { include: ['three/addons/loaders/FBXLoader.js'] },
  build: { chunkSizeWarningLimit: 3000 },
})
