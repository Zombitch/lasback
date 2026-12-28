import { Router } from 'express';
import { listMaps, getMap, createMap, updateMap, updateCard } from './luxatlasmap.controller.js';

const router = Router();

router.get('/', listMaps);
router.get('/:mapId', getMap);
router.post('/', createMap);
router.put('/:mapId', updateMap);
router.patch('/:mapId/cards/:cardId', updateCard);

export default router;
