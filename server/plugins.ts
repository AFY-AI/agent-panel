// Заготовка под плагины/виджеты на стороне сервера.
// Идея: каждый плагин — папка в ./plugins с manifest.json, который описывает виджет
// (название, какие данные он получает через /api/widgets/<id>). Пока возвращаем статический список.

export interface WidgetInfo {
  id: string;
  name: string;
  description: string;
  status: "ready" | "stub";
}

export function listWidgets(): WidgetInfo[] {
  return [
    { id: "clock", name: "Часы", description: "Пример простого виджета", status: "ready" },
    { id: "audit", name: "Журнал действий", description: "Последние события из audit.jsonl", status: "ready" },
    { id: "browser", name: "Браузер агента", description: "Встроенный браузер для агентов (ещё не сделан)", status: "stub" },
  ];
}

// Заглушка: данные по расходам провайдеров (Gemini, OpenRouter, ollama и т.д.).
export function providerUsage() {
  return {
    note: "Заглушка. Позже сюда подключим реальные данные по лимитам и расходам.",
    providers: [
      { id: "gemini", name: "Gemini", used: null, limit: null },
      { id: "openrouter", name: "OpenRouter", used: null, limit: null },
      { id: "ollama-cloud", name: "Ollama Cloud", used: null, limit: null },
    ],
  };
}
