import { ScrollView, type ScrollViewProps } from 'react-native';
import type { Ref } from 'react';

export function FormScrollView(
  props: ScrollViewProps & { ref?: Ref<ScrollView> },
) {
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      {...props}
    />
  );
}
