import { LuxAtlasMap } from './luxatlasmap.model.js';
import { deleteMap } from './luxatlasmap.controller.js';

export async function viewAtlasMaps(_req, res) {
  // Compute counts in MongoDB so large maps never leave the database in full.
  const maps = await LuxAtlasMap.aggregate([
    {
      $project: {
        _id: 0,
        mapId: 1,
        title: 1,
        updatedAt: 1,
        chapterCount: { $size: { $ifNull: ['$chapters', []] } },
        cardCount: { $size: { $ifNull: ['$cards', []] } },
      },
    },
    { $sort: { updatedAt: -1, mapId: 1 } },
  ]);

  res.set('Cache-Control', 'no-store');
  res.render('dashboard-luxatlasmap', { maps });
}

export function deleteAtlasMap(req, res) {
  // The public API accepts unconditional deletes. The dashboard always checks
  // the version that was displayed when the administrator selected the map.
  if (typeof req.body?.updatedAt !== 'string') {
    return res
      .status(400)
      .json({ success: false, message: 'Date de modification requise.' });
  }
  return deleteMap(req, res);
}
