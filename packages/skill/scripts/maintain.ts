#!/usr/bin/env node
import { getDB, output } from './lib.js';

const db = getDB();
const result = db.runMaintenance();
output({ ...result, message: 'Maintenance complete.' });
