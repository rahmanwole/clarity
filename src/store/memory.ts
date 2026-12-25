import AsyncStorage from '@react-native-async-storage/async-storage';
import { MemoryItem } from '../types/finance';

const MEMORY_KEY = 'clarity_ai_memories_v1';

const SEED_MEMORIES: MemoryItem[] = [];

export async function loadMemories(): Promise<MemoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(MEMORY_KEY);
    if (!raw) {
      await AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(SEED_MEMORIES));
      return SEED_MEMORIES;
    }
    const parsed: MemoryItem[] = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return SEED_MEMORIES;
    // Ensure any newly seeded memories are merged in without overwriting user-added ones
    const existingIds = new Set(parsed.map((m) => m.id));
    const missing = SEED_MEMORIES.filter((s) => !existingIds.has(s.id));
    if (missing.length > 0) {
      const merged = [...parsed, ...missing];
      await AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(merged));
      return merged;
    }
    return parsed;
  } catch {
    return SEED_MEMORIES;
  }
}

export async function saveMemories(memories: MemoryItem[]): Promise<void> {
  await AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(memories));
}

export function upsertMemory(existing: MemoryItem[], fact: string): MemoryItem[] {
  const clean = fact.trim();
  if (!clean) return existing;
  const norm = clean.toLowerCase();
  if (existing.some((m) => m.fact.toLowerCase() === norm)) return existing;
  return [
    {
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fact: clean,
      createdAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, 40);
}

export function removeMemoryByQuery(existing: MemoryItem[], query: string): MemoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return existing;
  return existing.filter((m) => !m.fact.toLowerCase().includes(q));
}
