#!/usr/bin/env node

import { startServer } from './src/server.js'
import { defaultConfigPath } from './src/config.js'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// Определяем путь к конфигурации
const configPath =
  process.env.CONFIG_PATH || resolve(__dirname, 'config', 'appsettings.json')

// Запускаем сервер
startServer(configPath, process.env, process.argv.slice(2)).catch((error) => {
  console.error('❌ Критическая ошибка:', error.message)
  process.exit(1)
})
