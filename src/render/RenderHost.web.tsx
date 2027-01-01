// Web: the render page in a sandboxed iframe, talking over postMessage.

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { RENDER_PAGE } from './page';
import type { RenderHostHandle, RenderHostProps } from './RenderHost';

export type { RenderHostHandle, RenderHostProps } from './RenderHost';

export const RenderHost = forwardRef<RenderHostHandle, RenderHostProps>(function RenderHost({ style, onMessage }, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useImperativeHandle(ref, () => ({
    post: (message) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), '*'),
  }));

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      try {
        handler.current(JSON.parse(e.data));
      } catch {
        // not ours
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  return (
    <View style={style}>
      <iframe
        ref={frame}
        srcDoc={RENDER_PAGE}
        sandbox="allow-scripts"
        title="Skin preview"
        style={{ ...StyleSheet.absoluteFillObject, border: 0, width: '100%', height: '100%', background: 'transparent' } as object}
      />
    </View>
  );
});
