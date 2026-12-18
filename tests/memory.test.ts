import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseService } from '../src/main/db/database';

describe('Local App Memory (DatabaseService)', () => {
  let tmpDir: string;
  let db: DatabaseService;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-desktop-mem-'));
    db = new DatabaseService(path.join(tmpDir, 'test.sqlite'), tmpDir);
    await db.init();
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enables local memory by default and persists toggle changes', () => {
    expect(db.getSettings().memoryEnabled).toBe(true);

    const updated = db.updateSettings({ memoryEnabled: false });
    expect(updated.memoryEnabled).toBe(false);
    expect(db.getSettings().memoryEnabled).toBe(false);

    db.updateSettings({ memoryEnabled: true });
    expect(db.getSettings().memoryEnabled).toBe(true);
  });

  it('supports adding, updating, deleting and clearing memories', () => {
    const m1 = db.addMemory({
      content: 'Rispondi sempre in italiano conciso',
      category: 'preference',
      source: 'manual'
    });
    const m2 = db.addMemory({
      content: 'Lavora su progetti di consulenza strategica',
      category: 'profile',
      source: 'auto'
    });

    expect(db.listMemories()).toHaveLength(2);
    expect(m1.category).toBe('preference');
    expect(m2.source).toBe('auto');

    const edited = db.updateMemory(m1.id, {
      content: 'Rispondi sempre in italiano con punti elenco',
      category: 'workflow'
    });
    expect(edited?.content).toBe('Rispondi sempre in italiano con punti elenco');
    expect(edited?.category).toBe('workflow');

    db.deleteMemory(m2.id);
    expect(db.listMemories().map((m) => m.id)).toEqual([m1.id]);

    db.clearMemories();
    expect(db.listMemories()).toHaveLength(0);
  });

  it('deduplicates semantically identical memories and normalizes invalid categories', () => {
    const first = db.addMemory({
      content: '  Preferisco grafici puliti! ',
      category: 'preference'
    });
    const duplicate = db.addMemory({
      content: 'preferisco grafici puliti',
      category: 'workflow'
    });

    expect(duplicate.id).toBe(first.id);
    expect(db.listMemories()).toHaveLength(1);
    expect(db.listMemories()[0].category).toBe('workflow');

    const fallback = db.addMemory({
      content: 'Nuova nota',
      category: 'unknown' as never
    });
    expect(fallback.category).toBe('general');
  });
});
