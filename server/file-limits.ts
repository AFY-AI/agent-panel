// Контракт файлового редактора: 1 МБ — это байты UTF-8, а не символы и не байты JSON.
export const MAX_FILE_BYTES = 1024 * 1024;
// JSON.stringify может закодировать каждый байт содержимого шестью ASCII-байтами (\u0000).
// Оставляем 64 КиБ на путь, отметку изменения и конверт JSON.
export const MAX_FILE_REQUEST_BYTES = 6 * MAX_FILE_BYTES + 64 * 1024;
