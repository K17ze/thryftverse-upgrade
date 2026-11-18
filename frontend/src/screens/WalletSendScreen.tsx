import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,ActivityIndicator,Alert} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {randomUUID} from 'expo-crypto';
import {FlagshipScreen,FlagshipHeader} from '../components/flagship';
import {AppIcon} from '../components/common/AppIcon';
import {useAppTheme} from '../theme/ThemeContext';
import { Control, Radius, Space, Stroke } from '../theme/designTokens';
import {useStore} from '../store/useStore';
import {useBiometricGate} from '../hooks/useBiometricGate';
import {useConnectivity} from '../hooks/useConnectivity';
import {useScreenCaptureProtection} from '../platform/screenCapture';
import {getCurrencyBalances,createFxQuote,formatMinorAmount,type FxQuotePayload} from '../services/fxApi';
import {getBeneficiaries,createBeneficiary,deleteBeneficiary,getTransfers,createTransfer,cancelTransfer,TRANSFER_CANCELLABLE_STATES,type BeneficiaryAccountType,type TransferPayload} from '../services/transfersApi';
import {ACCOUNT_TYPE_OPTIONS,BENEFICIARY_FIELD_SPECS} from '../../../packages/domain/beneficiaryFields';
import {decimalToMinor} from '../../../packages/domain/fiatMoney';
import {clearTransferAttempt,isDefinitiveTransferRejection,persistTransferAttempt,readTransferAttempt,type TransferCommand as Command} from '../services/transferAttempt';
import {parseApiError} from '../lib/apiClient';
import type {RootStackParamList} from '../navigation/types';
import {useAppTranslation} from '../i18n/useAppTranslation';

// Server transfer states are SCREAMING enums; users get a short reference and a
// plain-language status instead of the raw id/state pair.
const TRANSFER_STATUS_KEYS={QUOTE:'wallet.transfer.status.quote',AWAITING_FUNDS:'wallet.transfer.status.awaitingFunds',FUNDED:'wallet.transfer.status.funded',PROCESSING:'wallet.transfer.status.processing',CONVERTED:'wallet.transfer.status.converted',PAID_OUT:'wallet.transfer.status.paidOut',DELIVERED:'wallet.transfer.status.delivered',BOUNCED:'wallet.transfer.status.bounced',REFUNDED:'wallet.transfer.status.refunded',CANCELLED:'wallet.transfer.status.cancelled',FAILED:'wallet.transfer.status.failed'} as const;
type TransferStatusKey=keyof typeof TRANSFER_STATUS_KEYS;
const humanize=(value:string)=>{const spaced=value.toLowerCase().replace(/_/g,' ');return spaced.charAt(0).toUpperCase()+spaced.slice(1);};

export default function WalletSendScreen({navigation}:NativeStackScreenProps<RootStackParamList,'WalletSend'>){
  const {colors}=useAppTheme();const {t}=useAppTranslation('commerce');const owner=useStore(s=>s.currentUser?.id);const gate=useBiometricGate();const {isOffline}=useConnectivity();
  const transferRef=(id:string)=>t('wallet.transfer.reference',{ref:id.slice(0,8).toUpperCase()});
  const transferStatus=(state:string)=>{const key=TRANSFER_STATUS_KEYS[state as TransferStatusKey];return key?t(key):humanize(state);};
  useScreenCaptureProtection();
  const cache=useQueryClient();const lock=useRef(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [recipientId,setRecipientId]=useState(''),[source,setSource]=useState('GBP'),[amount,setAmount]=useState('');
  const [review,setReview]=useState<{command:Command;quote:FxQuotePayload|null;name:string}|null>(null);
  const [pending,setPending]=useState<Command|null>(null),[recoveryLoaded,setRecoveryLoaded]=useState(false),[receipt,setReceipt]=useState<TransferPayload|null>(null);
  const [editingRecipient,setEditingRecipient]=useState(false),[displayName,setDisplayName]=useState(''),[legalName,setLegalName]=useState(''),[country,setCountry]=useState('GB'),[currency,setCurrency]=useState('GBP');
  const [accountType,setAccountType]=useState<BeneficiaryAccountType>('sort_code'),[fields,setFields]=useState<Record<string,string>>({});
  const key=`thryft.transfer.attempt.v1:${owner??'guest'}`;
  const current=()=>!!owner&&useStore.getState().currentUser?.id===owner;
  useEffect(()=>{
    let active=true;setPending(null);setReceipt(null);setReview(null);setRecoveryLoaded(false);
    if(owner)void readTransferAttempt(AsyncStorage,owner).then(saved=>{
      if(!active)return;
      if(saved)setPending(saved);
      setRecoveryLoaded(true);
    }).catch(e=>{if(active)setError(parseApiError(e,t('wallet.send.actionFailed')).message);});
    return()=>{active=false;};
  },[owner,key]);
  const recipients=useQuery({queryKey:['transfers',owner,'beneficiaries'],queryFn:async()=>(await getBeneficiaries(owner!)).beneficiaries,enabled:!!owner});
  const transfers=useQuery({queryKey:['transfers',owner,'history'],queryFn:async()=>(await getTransfers()).transfers,enabled:!!owner});
  const balances=useQuery({queryKey:['transfers',owner,'pockets'],queryFn:()=>getCurrencyBalances(owner!),enabled:!!owner});
  const pockets=balances.data?[...balances.data.balances.filter(p=>p.currency!==balances.data!.fiatCurrency),{currency:balances.data.fiatCurrency,balanceMinor:balances.data.fiatBalanceMinor,version:0}]:[];
  const selected=recipients.data?.find(r=>r.id===recipientId);
  const run=async(action:()=>Promise<void>)=>{if(lock.current||!current())return;lock.current=true;setBusy(true);setError('');try{await action();}catch(e){if(current())setError(parseApiError(e,t('wallet.send.actionFailed')).message);}finally{lock.current=false;setBusy(false);}};
  const refresh=async()=>{await cache.invalidateQueries({queryKey:['transfers',owner]});await cache.invalidateQueries({queryKey:['wallet']});};
  const send=async(command:Command)=>{
    if(!await gate.authenticate(t('wallet.send.confirmTransfer')))return;
    if(!current())throw new Error(t('wallet.send.accountChanged'));
    const account=owner;if(!account)throw new Error(t('wallet.send.signInToSend'));
    await persistTransferAttempt(AsyncStorage,account,command);
    if(!current())throw new Error(t('wallet.send.accountChangedResume'));
    setPending(command);
    let result:Awaited<ReturnType<typeof createTransfer>>;
    try { result=await createTransfer(command); }
    catch(error) {
      if(isDefinitiveTransferRejection(error)) {
        await clearTransferAttempt(AsyncStorage,account);
        if(current())setPending(null);
      }
      throw error;
    }
    if(!current())return;
    if(!result?.transfer?.id||!result.transfer.idempotencyKey||result.transfer.idempotencyKey!==command.idempotencyKey)throw new Error(t('wallet.send.unconfirmedResponse'));
    await clearTransferAttempt(AsyncStorage,account);setPending(null);setReview(null);setReceipt(result.transfer);await refresh();
  };
  // One control grammar for the whole send flow: a 44pt floor (Control.hit),
  // the row's own radius/stroke, pressed feedback, and a disabled state that
  // also reads as disabled when offline. Selectable rows (recipient, source,
  // account type) pass `selected` and render the wallet radio grammar —
  // role=radio + accessibilityState + a trailing radio glyph — so the choice
  // is announced, not carried by a '✓ ' text prefix a screen reader skips.
  const button=(label:string,onPress:()=>void,disabled=false,selected?:boolean)=>{
    const isDisabled=disabled||busy||isOffline;const selectable=selected!==undefined;
    return <Pressable accessibilityRole={selectable?'radio':'button'} accessibilityState={selectable?{selected,disabled:isDisabled}:{disabled:isDisabled}} disabled={isDisabled} onPress={onPress} style={({pressed})=>[{minHeight:Control.hit,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:Space.sm,paddingHorizontal:Space.md,paddingVertical:Space.sm,borderColor:selectable&&selected?colors.brand:colors.border,borderWidth:Stroke.standard,borderRadius:Radius.sm,backgroundColor:selectable&&selected?colors.brandSubtle:'transparent',opacity:isDisabled?0.5:pressed?0.7:1}]}><Text style={{color:selectable?colors.textPrimary:colors.brand,fontVariant:['tabular-nums'],flexShrink:1}}>{label}</Text>{selectable&&<AppIcon name={selected?'radio-button-on':'radio-button-off'} size="sm" color={selected?'brand':'textMuted'} decorative/>}</Pressable>;
  };
  const input=(label:string,value:string,set:(v:string)=>void,numeric=false)=><View style={{gap:Space.xs}}><Text style={{color:colors.textSecondary}}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} editable={!busy&&!pending} keyboardType={numeric?'decimal-pad':'default'} autoCapitalize="none" style={{minHeight:Control.hit,color:colors.textPrimary,borderColor:colors.border,borderWidth:Stroke.standard,borderRadius:Radius.sm,paddingHorizontal:Space.md,paddingVertical:Space.sm,fontVariant:['tabular-nums']}}/></View>;
  return <FlagshipScreen header={<FlagshipHeader title={t('wallet.sendMoney')} onBack={()=>navigation.goBack()}/>} scrollEnabled={false}>
    <ScrollView contentContainerStyle={{padding:Space.md,gap:Space.md}} keyboardShouldPersistTaps="handled">
      {!owner?<Text style={{color:colors.textPrimary}}>{t('wallet.send.signInPrompt')}</Text>:<>
        <Text style={{color:colors.textMuted}}>{t('wallet.send.reviewNote')}</Text>
        {isOffline&&<Text style={{color:colors.warningText}}>{t('wallet.send.offlineNote')}</Text>}
        {(error||recipients.error||transfers.error||balances.error)&&<Text accessibilityRole="alert" style={{color:colors.dangerText}}>{error||parseApiError(recipients.error??transfers.error??balances.error,t('wallet.send.actionFailed')).message}</Text>}
        {busy&&<ActivityIndicator color={colors.brand}/>}
        {pending?<View style={{gap:Space.sm}}><Text style={{color:colors.warningText}}>{t('wallet.send.pendingResume')}</Text>{button(t('wallet.send.checkAndResume'),()=>void run(()=>send(pending)))}</View>:<>
          <Text style={{color:colors.textPrimary}}>{t('wallet.send.recipients')}</Text>
          {recipients.isLoading&&<ActivityIndicator color={colors.brand}/>}
          {recipients.data?.map(r=><View key={r.id} style={{gap:Space.xs}}>{button(`${r.displayName} · ${r.currency} · ${humanize(r.status)}`,()=>{setRecipientId(r.id);setReview(null);},r.status!=='active'&&r.status!=='ACTIVE',recipientId===r.id)}{button(t('wallet.send.removeRecipientNamed',{name:r.displayName}),()=>Alert.alert(t('wallet.send.removeRecipientTitle'),r.displayName,[{text:t('wallet.send.cancelAction'),style:'cancel'},{text:t('wallet.send.removeRecipient'),style:'destructive',onPress:()=>void run(async()=>{await deleteBeneficiary(owner,r.id);await refresh();})}]))}</View>)}
          {!recipients.isLoading&&recipients.data?.length===0&&<Text style={{color:colors.textMuted}}>{t('stateCopy:variants.empty.headline')}</Text>}
          {button(editingRecipient?t('wallet.send.closeRecipientForm'):t('wallet.send.addRecipient'),()=>setEditingRecipient(!editingRecipient))}
          {editingRecipient&&<View style={{gap:Space.sm}}>
            {input(t('wallet.send.recipientName'),displayName,setDisplayName)}{input(t('wallet.send.legalName'),legalName,setLegalName)}{input(t('wallet.send.countryCode'),country,v=>setCountry(v.toUpperCase()))}{input(t('wallet.send.currencyCode'),currency,v=>setCurrency(v.toUpperCase()))}
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:Space.xs}}>{ACCOUNT_TYPE_OPTIONS.map(option=><View key={option.value}>{button(option.label,()=>{setAccountType(option.value);setFields({});},false,accountType===option.value)}</View>)}</View>
            {BENEFICIARY_FIELD_SPECS[accountType].map(spec=><View key={spec.name}>{input(`${spec.label}${spec.required?' *':''}`,fields[spec.name]??'',value=>setFields(previous=>({...previous,[spec.name]:value})),spec.inputMode==='numeric')}</View>)}
            {button(t('wallet.send.saveRecipient'),()=>void run(async()=>{
              const normalized=Object.fromEntries(BENEFICIARY_FIELD_SPECS[accountType].map(spec=>{const value=(fields[spec.name]??'').trim();return [spec.name,spec.normalize==='digits'?value.replace(/\D/g,''):spec.normalize==='upper'?value.replace(/[\s-]/g,'').toUpperCase():value];}));
              const result=await createBeneficiary(owner,{displayName:displayName.trim(),legalName:legalName.trim()||undefined,countryCode:country,currency,accountType,fields:normalized});
              if(current()){setRecipientId(result.beneficiary.id);setEditingRecipient(false);await refresh();}
            }),!displayName.trim()||BENEFICIARY_FIELD_SPECS[accountType].some(spec=>spec.required&&!fields[spec.name]?.trim()))}
          </View>}
          <Text style={{color:colors.textPrimary}}>{t('wallet.send.sourceBalance')}</Text>
          {balances.isLoading&&<ActivityIndicator color={colors.brand}/>}
          <View style={{gap:Space.xs}}>{pockets.map(p=><View key={p.currency}>{button(`${p.currency} · ${formatMinorAmount(p.balanceMinor,p.currency)}`,()=>{setSource(p.currency);setReview(null);},p.balanceMinor<=0,source===p.currency)}</View>)}</View>
          {input(t('wallet.send.amountToSend'),amount,value=>{setAmount(value);setReview(null);},true)}
          {button(t('wallet.send.reviewTransfer'),()=>void run(async()=>{
            if(!selected)throw new Error(t('wallet.send.chooseRecipient'));
            const minor=decimalToMinor(amount,source),pocket=pockets.find(p=>p.currency===source);
            if(BigInt(minor)<=0n||!pocket||BigInt(minor)>BigInt(pocket.balanceMinor))throw new Error(t('wallet.send.amountOutOfRange'));
            const quote=source!==selected.currency?(await createFxQuote({sourceCurrency:source,targetCurrency:selected.currency,fixedSide:'source',amountMinor:minor,idempotencyKey:randomUUID()})).quote:null;
            if(!current())return;
            setReview({name:selected.displayName,quote,command:{beneficiaryId:selected.id,idempotencyKey:randomUUID(),...(quote?{quoteId:quote.id}:{sourceCurrency:source,sourceAmountMinor:minor})}});
          }),!selected||!amount||!recoveryLoaded)}
          {review&&<View style={{gap:Space.sm}}><Text style={{color:colors.textPrimary,fontVariant:['tabular-nums']}}>{review.quote?t('wallet.send.reviewQuoteLine',{name:review.name,source:formatMinorAmount(review.quote.sourceAmountMinor,review.quote.sourceCurrency),target:formatMinorAmount(review.quote.targetAmountMinor,review.quote.targetCurrency),fee:formatMinorAmount(review.quote.feeMinor,review.quote.feeCurrency),rate:review.quote.customerRate,expires:review.quote.expiresAt}):t('wallet.send.reviewSameCurrencyLine',{name:review.name,amount,currency:source})}</Text>{button(t('wallet.send.authenticateAndSend'),()=>void run(async()=>{if(review.quote&&Date.parse(review.quote.expiresAt)<=Date.now())throw new Error(t('wallet.send.quoteExpired'));await send(review.command);}))}</View>}
        </>}
        {receipt&&<Text accessibilityRole="alert" style={{color:colors.textPrimary,fontVariant:['tabular-nums']}}>{t('wallet.send.receiptLine',{ref:transferRef(receipt.id),status:transferStatus(receipt.state)})} {formatMinorAmount(receipt.sourceAmountMinor,receipt.sourceCurrency)} → {formatMinorAmount(receipt.targetAmountMinor,receipt.targetCurrency)}{receipt.failureMessage?` · ${receipt.failureMessage}`:''}</Text>}
        <Text style={{color:colors.textPrimary}}>{t('wallet.send.transferHistory')}</Text>
        {button(t('wallet.send.refreshHistory'),()=>void run(refresh))}
        {transfers.isLoading&&<ActivityIndicator color={colors.brand}/>}
        {!transfers.isLoading&&transfers.data?.length===0&&<Text style={{color:colors.textMuted}}>{t('wallet.history.emptyTitle')}</Text>}
        {transfers.data?.map(transfer=><View key={transfer.id} style={{gap:Space.xs}}><Text style={{color:colors.textPrimary,fontVariant:['tabular-nums']}}>{transferRef(transfer.id)} · {transferStatus(transfer.state)} · {formatMinorAmount(transfer.targetAmountMinor,transfer.targetCurrency)}{transfer.failureMessage?` · ${transfer.failureMessage}`:''}</Text>{TRANSFER_CANCELLABLE_STATES.has(transfer.state)&&button(t('wallet.send.cancelTransfer'),()=>Alert.alert(t('wallet.send.cancelTransferTitle'),t('wallet.send.cancelTransferBody'),[{text:t('wallet.send.keepTransfer'),style:'cancel'},{text:t('wallet.send.cancelTransfer'),style:'destructive',onPress:()=>void run(async()=>{const result=await cancelTransfer(transfer.id);if(current()){setReceipt(result.transfer);await refresh();}})}]))}</View>)}
      </>}
    </ScrollView>
  </FlagshipScreen>;
}
