// Phone: the render page in a WebView. See RenderHost.web.tsx for web.

import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { RENDER_PAGE } from './page';

export interface RenderHostHandle {
  post(message: object): void;
}

export interface RenderHostProps {
  style?: StyleProp<ViewStyle>;
  onMessage: (message: { type: string; [key: string]: unknown }) => void;
}

export const RenderHost = forwardRef<RenderHostHandle, RenderHostProps>(function RenderHost({ style, onMessage }, ref) {
  const view = useRef<WebView>(null);
  useImperativeHandle(ref, () => ({
    post: (message) => view.current?.injectJavaScript(`window.receive(${JSON.stringify(message)});true;`),
  }));
  return (
    <WebView
      ref={view}
      // An https base so the page may load skin textures (which send CORS headers) into WebGL.
      source={{ html: RENDER_PAGE, baseUrl: 'https://localhost/' }}
      originWhitelist={['*']}
      onMessage={(e) => {
        try {
          onMessage(JSON.parse(e.nativeEvent.data));
        } catch {
          // not ours
        }
      }}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setBuiltInZoomControls={false}
      style={[{ backgroundColor: 'transparent' }, style]}
      containerStyle={{ backgroundColor: 'transparent' }}
    />
  );
});
