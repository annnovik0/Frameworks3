/**
 * Репозиторий для работы с товарами
 * Хранит данные в памяти
 */

function randomId() {
  return (
    Math.random().toString(36).substring(2, 15) +
    Math.random().toString(36).substring(2, 15)
  )
}

export function createItemsRepo() {
  const map = new Map()

  // Добавляем тестовые данные
  const testItems = [
    { name: 'Ноутбук', price: 50000 },
    { name: 'Мышь', price: 1500 },
    { name: 'Клавиатура', price: 3000 },
  ]

  testItems.forEach((item) => {
    const id = randomId()
    map.set(id, { id, ...item })
  })

  return {
    /**
     * Получить список всех товаров
     * @returns {Array} отсортированный по имени массив
     */
    list() {
      return Array.from(map.values()).sort((a, b) =>
        a.name.localeCompare(b.name, 'ru'),
      )
    },

    /**
     * Получить товар по ID
     * @param {string} id
     * @returns {object|null}
     */
    get(id) {
      return map.get(id) ?? null
    },

    /**
     * Создать новый товар
     * @param {string} name
     * @param {number} price
     * @returns {object}
     */
    create(name, price) {
      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        throw new Error('Некорректное имя товара')
      }
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error('Цена должна быть положительным числом')
      }

      const id = randomId()
      const item = { id, name: name.trim(), price: Number(price) }
      map.set(id, item)
      return item
    },
  }
}
