import { Router } from 'express';
import {
  listMaps,
  getMap,
  createMap,
  updateMap,
  updateCard,
  clearMap,
  deleteMap,
  deleteCard,
} from './luxatlasmap.controller.js';

const router = Router();

router.get('/', listMaps);
router.get('/:mapId', getMap);
router.post('/', createMap);
router.put('/:mapId', updateMap);
router.delete('/:mapId/content', clearMap);
router.delete('/:mapId', deleteMap);
router.patch('/:mapId/cards/:cardId', updateCard);
router.delete('/:mapId/cards/:cardId', deleteCard);

export default router;
