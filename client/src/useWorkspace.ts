import { useEffect, useState } from 'react';
import { api, message, type Workspace } from './api';

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [error, fail] = useState('');
  const [revision, advance] = useState(0);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let version = '';
    let pending = false;
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const next = await api.workspace(version, signal);
        if (signal.aborted || !next) return;
        version = next.version;
        setWorkspace(next);
        advance(v => v + 1);
        fail('');
      } catch (e) {
        // После обрыва читаем полный ответ, даже если версия осталась прежней.
        version = '';
        if (!signal.aborted) fail(message(e));
      } finally { pending = false; }
    }
    void check();
    const timer = setInterval(check, 3000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [attempt]);
  return { workspace, error, revision, refresh: () => retry(v => v + 1) };
}
