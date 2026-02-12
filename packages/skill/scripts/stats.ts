#!/usr/bin/env node
import { getDB, output } from './lib.js';

const db = getDB();
const stats = db.getStats();
output(stats);
