import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export type TrackDownload = () => (reason?: unknown) => void;

export function useDownloadFeedback(readable: boolean) {
  const pending = useRef(0);
  const mounted = useRef(false);
  const [denied, setDenied] = useState(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!readable && pending.current) setDenied(true);
  }, [readable]);
  const trackDownload = useCallback<TrackDownload>(() => {
    pending.current++;
    setDenied(false);
    return (reason) => {
      pending.current--;
      if (
        mounted.current &&
        reason &&
        typeof reason === 'object' &&
        'code' in reason &&
        reason.code === 'permissionDenied'
      )
        setDenied(true);
    };
  }, []);
  return { trackDownload, downloadError: denied ? '读取授权不可用，附件下载已停止。' : '' };
}
