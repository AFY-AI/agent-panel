// Единственный список core-виджетов.
//
// Сервер берёт отсюда, что показать в блоке «Виджеты», веб — какие компоненты
// должны существовать (реестр в web/src/widgets/WidgetArea.tsx типизирован по
// CoreWidgetId, поэтому забытый компонент — ошибка сборки, а не пустая карточка).
// Файл намеренно без зависимостей от node: его импортирует и фронтенд.

export const CORE_WIDGET_IDS = ["clock", "audit", "browser"] as const;

export type CoreWidgetId = (typeof CORE_WIDGET_IDS)[number];

export interface CoreWidget {
  id: CoreWidgetId;
  name: string;
  description: string;
}

export const CORE_WIDGETS: CoreWidget[] = [
  { id: "clock", name: "Часы", description: "Текущее время в браузере" },
  { id: "audit", name: "Журнал действий", description: "Последние события из audit.jsonl" },
  { id: "browser", name: "Браузер агента", description: "Чтение публичных веб-страниц с сервера (без JS)" },
];
