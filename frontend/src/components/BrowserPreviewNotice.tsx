import React from 'react';
import {Platform,View,Text,Pressable,Linking} from 'react-native';
import {useAppTheme} from '../theme/ThemeContext';
import {Space} from '../theme/designTokens';
/** Expo browser is an explicit developer preview. Consumer browser entry
 * points start Next.js, which owns browser payments, storage and streaming. */
export function BrowserPreviewNotice(){
  const {colors}=useAppTheme();
  if(Platform.OS!=='web')return null;
  const url=process.env.EXPO_PUBLIC_WEB_APP_URL?.trim()||(__DEV__?'http://localhost:3000':null);
  return <View accessibilityRole="alert" style={{padding:Space.sm,backgroundColor:colors.surface,borderBottomColor:colors.border,borderBottomWidth:1}}>
    <Text style={{color:colors.textPrimary}}>Browser preview: payments, live video and offline storage require the supported web app.</Text>
    {url&&/^https?:\/\//i.test(url)&&<Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(url)}><Text style={{color:colors.brand,paddingVertical:Space.xs}}>Open web app</Text></Pressable>}
  </View>;
}
