import cors from "cors";
import express from "express";
import service from "./service.mjs";
import { addDays, dayIndex, formatDate, parseDate, todayUtcDate } from "./dates.js";

// The service declaration supplies the database and the port; nothing comes
// from the environment.
const { db } = service.load();
const orm = db.client.orm.public;
const app = express();
const PORT = service.port();
const MAX_REPEAT_DAYS = 365;

app.use(cors());
app.use(express.json());

function rowDayIndex(row, day) {
  return dayIndex({ ...row, startDate: parseDate(row.startDate) }, day);
}

function activityJson(activity, day) {
  const index = day ? rowDayIndex(activity, day) : null;
  const completed = day
    ? activity.completions.some((c) => c.date === formatDate(day))
    : undefined;
  return {
    id: activity.id,
    title: activity.title,
    notes: activity.notes,
    startDate: activity.startDate,
    startTime: activity.startTime,
    repeatDays: activity.repeatDays,
    dayIndex: index,
    completed: completed ?? false,
    createdAt: activity.createdAt.toISOString(),
    updatedAt: activity.updatedAt.toISOString(),
  };
}

function readStartTime(value, { required = false } = {}) {
  if (value == null || String(value).trim() === "") {
    return required ? null : "09:00";
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value).trim());
  return match ? `${match[1]}:${match[2]}` : null;
}

function readRepeatDays(value, fallback = 1) {
  const n = Number(value ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > MAX_REPEAT_DAYS) return null;
  return n;
}

const route = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/activities", route(async (req, res) => {
  const day = parseDate(req.query.date) ?? todayUtcDate();
  const earliest = addDays(day, -(MAX_REPEAT_DAYS - 1));
  const rows = await orm.Activity
    .where((a) => a.startDate.lte(formatDate(day)))
    .where((a) => a.startDate.gte(formatDate(earliest)))
    .include("completions", (c) => c.where((m) => m.date.eq(formatDate(day))))
    .orderBy([(a) => a.startDate.asc(), (a) => a.createdAt.asc()])
    .all();
  const activities = rows
    .filter((row) => rowDayIndex(row, day) != null)
    .map((row) => activityJson(row, day));
  res.json({ date: formatDate(day), activities });
}));

app.post("/activities", route(async (req, res) => {
  const title = String(req.body?.title ?? "").trim();
  if (!title) {
    res.status(400).json({ error: "Title is required." });
    return;
  }
  const notesRaw = req.body?.notes;
  const notes =
    notesRaw == null || String(notesRaw).trim() === ""
      ? null
      : String(notesRaw).trim();
  const startDate = parseDate(req.body?.startDate) ?? todayUtcDate();
  const repeatDays = readRepeatDays(req.body?.repeatDays, 1);
  if (repeatDays == null) {
    res.status(400).json({ error: `Repeat days must be 1–${MAX_REPEAT_DAYS}.` });
    return;
  }
  const startTime = readStartTime(req.body?.startTime, { required: true });
  if (startTime == null) {
    res.status(400).json({ error: "startTime must be HH:mm, for example 07:30." });
    return;
  }

  const created = await orm.Activity
    .include("completions")
    .create({
      title,
      notes,
      startDate: formatDate(startDate),
      startTime,
      repeatDays,
    });
  res.status(201).json(activityJson(created, startDate));
}));

app.patch("/activities/:id", route(async (req, res) => {
  const existing = await orm.Activity.first({ id: req.params.id });
  if (!existing) {
    res.status(404).json({ error: "Activity not found." });
    return;
  }

  const data = {};
  if (req.body?.title != null) {
    const title = String(req.body.title).trim();
    if (!title) {
      res.status(400).json({ error: "Title is required." });
      return;
    }
    data.title = title;
  }
  if (req.body?.notes != null) {
    const notes = String(req.body.notes).trim();
    data.notes = notes === "" ? null : notes;
  }
  if (req.body?.startDate != null) {
    const startDate = parseDate(req.body.startDate);
    if (!startDate) {
      res.status(400).json({ error: "startDate must be YYYY-MM-DD." });
      return;
    }
    data.startDate = formatDate(startDate);
  }
  if (req.body?.repeatDays != null) {
    const repeatDays = readRepeatDays(req.body.repeatDays);
    if (repeatDays == null) {
      res.status(400).json({ error: `Repeat days must be 1–${MAX_REPEAT_DAYS}.` });
      return;
    }
    data.repeatDays = repeatDays;
  }
  if (req.body?.startTime != null) {
    const startTime = readStartTime(req.body.startTime, { required: true });
    if (startTime == null) {
      res.status(400).json({ error: "startTime must be HH:mm, for example 07:30." });
      return;
    }
    data.startTime = startTime;
  }

  const updated = await orm.Activity
    .include("completions")
    .where({ id: existing.id })
    .update(data);
  res.json(activityJson(updated, parseDate(updated.startDate)));
}));

app.delete("/activities/:id", route(async (req, res) => {
  const existing = await orm.Activity.first({ id: req.params.id });
  if (!existing) {
    res.status(404).json({ error: "Activity not found." });
    return;
  }
  await orm.Activity.where({ id: req.params.id }).delete();
  res.status(204).end();
}));

app.post("/activities/:id/completions", route(async (req, res) => {
  const activity = await orm.Activity.first({ id: req.params.id });
  if (!activity) {
    res.status(404).json({ error: "Activity not found." });
    return;
  }
  const day = parseDate(req.body?.date) ?? todayUtcDate();
  if (rowDayIndex(activity, day) == null) {
    res.status(400).json({ error: "That date is outside this activity." });
    return;
  }
  await orm.Completion.upsert({
    create: { activityId: activity.id, date: formatDate(day) },
    update: {},
  });
  const fresh = await orm.Activity
    .include("completions", (c) => c.where((m) => m.date.eq(formatDate(day))))
    .first({ id: activity.id });
  res.json(activityJson(fresh, day));
}));

app.delete("/activities/:id/completions", route(async (req, res) => {
  const day = parseDate(req.query.date) ?? todayUtcDate();
  await orm.Completion
    .where({ activityId: req.params.id, date: formatDate(day) })
    .deleteAll();
  const activity = await orm.Activity
    .include("completions", (c) => c.where((m) => m.date.eq(formatDate(day))))
    .first({ id: req.params.id });
  if (!activity) {
    res.status(404).json({ error: "Activity not found." });
    return;
  }
  res.json(activityJson(activity, day));
}));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Daily activity API listening on http://0.0.0.0:${PORT}`);
});
