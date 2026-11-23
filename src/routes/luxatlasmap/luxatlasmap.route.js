import { Router } from 'express';
import { listMaps, getMap, createMap, updateMap } from './luxatlasmap.controller.js';

const router = Router();

router.get('/', listMaps);
router.get('/:mapId', getMap);
router.post('/', createMap);
router.put('/:mapId', updateMap);

export default router;
