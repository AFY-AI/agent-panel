import express from "express";
import { requireAuth } from "./auth.js";
import { MAX_FILE_REQUEST_BYTES } from "./file-limits.js";

const ordinaryJson = express.json({ limit: "100kb" });
const fileJson = express.json({ limit: MAX_FILE_REQUEST_BYTES });

export const requestJson: express.RequestHandler = (req, res, next) => {
  if (req.method === "PUT" && req.path === "/api/files/content") {
    // Отклоняем запрос без токена до того, как выделять большой буфер под тело.
    requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      fileJson(req, res, next);
    });
    return;
  }
  ordinaryJson(req, res, next);
};

export const requestJsonError: express.ErrorRequestHandler = (err, _req, res, next) => {
  if (err?.type === "entity.too.large") {
    res.status(413).json({ error: "Запрос слишком большой. Файловый редактор сохраняет текст до 1 МБ; сократи содержимое и повтори сохранение." });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Некорректный JSON запроса." });
    return;
  }
  next(err);
};
