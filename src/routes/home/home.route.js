import { Router } from 'express';
import { Visit } from '../visit/visit.model.js';
import { Event } from '../analytics/analytics.model.js';
import { SaveVersion } from '../cloud-save/saveVersion.model.js';
import { Player } from '../cloud-save/player.model.js';
import { FeatureInterruptor } from '../feature-interruptor/feature-interruptor.model.js';
import { apiRegistry } from './api-registry.js';

const router = Router();

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}j`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

// Group by calendar day and preserve the rolling 24-hour totals in the same query.
function activity(model, start, since24h) {
  return model.aggregate([
    { $match: { createdAt: { $gte: start } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        count: { $sum: 1 },
        recent: { $sum: { $cond: [{ $gte: ['$createdAt', since24h] }, 1, 0] } },
      },
    },
  ]);
}

router.get('/', async (_req, res, next) => {
  try {
    const today = new Date();
    const dayMs = 86400000;
    const since24h = new Date(today.getTime() - dayMs);
    const midnight = new Date(today).setUTCHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => ({
      date: new Date(midnight - (6 - i) * dayMs),
    }));

    const [
      totalVisits,
      totalEvents,
      totalSaves,
      totalPlayers,
      totalFeatureFlags,
      visits,
      events,
    ] = await Promise.all([
      Visit.countDocuments(),
      Event.countDocuments(),
      SaveVersion.countDocuments(),
      Player.countDocuments(),
      FeatureInterruptor.countDocuments(),
      activity(Visit, days[0].date, since24h),
      activity(Event, days[0].date, since24h),
    ]);

    for (const day of days) {
      const key = day.date.toISOString().slice(0, 10);
      day.visits = visits.find((row) => row._id === key)?.count ?? 0;
      day.events = events.find((row) => row._id === key)?.count ?? 0;
    }

    res.render('home', {
      today,
      days,
      totalVisits,
      totalEvents,
      totalSaves,
      totalPlayers,
      totalFeatureFlags,
      recentVisits: visits.reduce((sum, row) => sum + row.recent, 0),
      recentEvents: events.reduce((sum, row) => sum + row.recent, 0),
      uptime: formatUptime(Math.floor(process.uptime())),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/api', (_req, res) => {
  res.render('home-api', { apiSpecs: apiRegistry });
});

export default router;
