import React from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { BottomSheet } from './BottomSheet';

/** Full-screen host for sheets launched from compact rows, cards or headers. */
export function ModalBottomSheet(props: React.ComponentProps<typeof BottomSheet>) {
  return (
    <Modal visible={props.visible} transparent animationType="fade" statusBarTranslucent
      onRequestClose={props.onDismiss}>
      <View style={styles.host}>
        <BottomSheet {...props} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({ host: { flex: 1 } });
