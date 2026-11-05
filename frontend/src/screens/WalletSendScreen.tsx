import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,ActivityIndicator,Alert} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {randomUUID} from 'expo-crypto';
import {FlagshipScreen,FlagshipHeader} from '../components/flagship';
import {useAppTheme} from '../theme/ThemeContext';
import { Radius, Space, Stroke } from '../theme/designTokens';
import {useStore} from '../store/useStore';
import {useBiometricGate} from '../hooks/useBiometricGate';
import {useConnectivity} from '../hooks/useConnectivity';
import {useScreenCaptureProtection} from '../platform/screenCapture';
import {getCurrencyBalances,createFxQuote,formatMinorAmount,type FxQuotePayload} from '../services/fxApi';
import {getBeneficiaries,createBeneficiary,deleteBeneficiary,getTransfers,createTransfer,cancelTransfer,TRANSFER_CANCELLABLE_STATES,type BeneficiaryAccountType,type TransferPayload} from '../services/transfersApi';
import {ACCOUNT_TYPE_OPTIONS,BENEFICIARY_FIELD_SPECS} from '../../../packages/domain/beneficiaryFields';
import {decimalToMinor} from '../../../packages/domain/fiatMoney';
import {clearTransferAttempt,isDefinitiveTransferRejection,persistTransferAttempt,readTransferAttempt,type TransferCommand as Command} from '../services/transferAttempt';
import type {RootStackParamList} from '../navigation/types';

export default function WalletSendScreen({navigation}:NativeStackScreenProps<RootStackParamList,'WalletSend'>){
  const {colors}=useAppTheme();const owner=useStore(s=>s.currentUser?.id);const gate=useBiometricGate();const {isOffline}=useConnectivity();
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
    }).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[owner,key]);
  const recipients=useQuery({queryKey:['transfers',owner,'beneficiaries'],queryFn:async()=>(await getBeneficiaries(owner!)).beneficiaries,enabled:!!owner});
  const transfers=useQuery({queryKey:['transfers',owner,'history'],queryFn:async()=>(await getTransfers()).transfers,enabled:!!owner});
  const balances=useQuery({queryKey:['transfers',owner,'pockets'],queryFn:()=>getCurrencyBalances(owner!),enabled:!!owner});
  const pockets=balances.data?[...balances.data.balances.filter(p=>p.currency!==balances.data!.fiatCurrency),{currency:balances.data.fiatCurrency,balanceMinor:balances.data.fiatBalanceMinor,version:0}]:[];
  const selected=recipients.data?.find(r=>r.id===recipientId);
  const run=async(action:()=>Promise<void>)=>{if(lock.current||!current())return;lock.current=true;setBusy(true);setError('');try{await action();}catch(e){if(current())setError(e instanceof Error?e.message:'Action failed.');}finally{lock.current=false;setBusy(false);}};
  const refresh=async()=>{await cache.invalidateQueries({queryKey:['transfers',owner]});await cache.invalidateQueries({queryKey:['wallet']});};
  const send=async(command:Command)=>{
    if(!await gate.authenticate('Confirm this transfer'))return;
    if(!current())throw new Error('Your account changed.');
    const account=owner;if(!account)throw new Error('Sign in to send a transfer.');
    await persistTransferAttempt(AsyncStorage,account,command);
    if(!current())throw new Error('Your account changed. The saved transfer will be reconciled when you return to that account.');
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
    if(!result?.transfer?.id||!result.transfer.idempotencyKey||result.transfer.idempotencyKey!==command.idempotencyKey)throw new Error('Transfer response could not be confirmed. Resume the saved transfer to reconcile it.');
    await clearTransferAttempt(AsyncStorage,account);setPending(null);setReview(null);setReceipt(result.transfer);await refresh();
  };
  const button=(label:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled||busy||isOffline} onPress={onPress} style={{padding:Space.sm,borderColor:colors.border,borderWidth: Stroke.standard,borderRadius:Radius.sm,opacity:disabled||busy?0.5:1}}><Text style={{color:colors.brand}}>{label}</Text></Pressable>;
  const input=(label:string,value:string,set:(v:string)=>void,numeric=false)=><View style={{gap:Space.xs}}><Text style={{color:colors.textSecondary}}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} editable={!busy&&!pending} keyboardType={numeric?'decimal-pad':'default'} autoCapitalize="none" style={{color:colors.textPrimary,borderColor:colors.border,borderWidth: Stroke.standard,borderRadius:Radius.sm,padding:Space.sm}}/></View>;
  return <FlagshipScreen header={<FlagshipHeader title="Send money" onBack={()=>navigation.goBack()}/>} scrollEnabled={false}>
    <ScrollView contentContainerStyle={{padding:Space.md,gap:Space.md}} keyboardShouldPersistTaps="handled">
      {!owner?<Text style={{color:colors.textPrimary}}>Sign in to manage recipients and transfers.</Text>:<>
        <Text style={{color:colors.textMuted}}>Review the recipient, source amount and any exchange quote before confirming. Transfer status is reported by the server.</Text>
        {isOffline&&<Text style={{color:colors.warningText}}>You are offline. Saved transfer recovery is retained.</Text>}
        {(error||recipients.error||transfers.error||balances.error)&&<Text accessibilityRole="alert" style={{color:colors.dangerText}}>{error||(recipients.error??transfers.error??balances.error)?.message}</Text>}
        {busy&&<ActivityIndicator color={colors.brand}/>}
        {pending?<View style={{gap:Space.sm}}><Text style={{color:colors.warningText}}>An earlier transfer has an unresolved result. Resume the same operation before starting another.</Text>{button('Check and resume saved transfer',()=>void run(()=>send(pending)))}</View>:<>
          <Text style={{color:colors.textPrimary}}>Recipients</Text>
          {recipients.isLoading&&<ActivityIndicator color={colors.brand}/>}
          {recipients.data?.map(r=><View key={r.id} style={{gap:Space.xs}}>{button(`${recipientId===r.id?'✓ ':''}${r.displayName} · ${r.currency} · ${r.status}`,()=>{setRecipientId(r.id);setReview(null);},r.status!=='active'&&r.status!=='ACTIVE')}{button(`Remove ${r.displayName}`,()=>Alert.alert('Remove recipient?',r.displayName,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>void run(async()=>{await deleteBeneficiary(owner,r.id);await refresh();})}]))}</View>)}
          {button(editingRecipient?'Close recipient form':'Add recipient',()=>setEditingRecipient(!editingRecipient))}
          {editingRecipient&&<View style={{gap:Space.sm}}>
            {input('Recipient name',displayName,setDisplayName)}{input('Legal name',legalName,setLegalName)}{input('Country code',country,v=>setCountry(v.toUpperCase()))}{input('Currency code',currency,v=>setCurrency(v.toUpperCase()))}
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:Space.xs}}>{ACCOUNT_TYPE_OPTIONS.map(option=><View key={option.value}>{button(`${accountType===option.value?'✓ ':''}${option.label}`,()=>{setAccountType(option.value);setFields({});})}</View>)}</View>
            {BENEFICIARY_FIELD_SPECS[accountType].map(spec=><View key={spec.name}>{input(`${spec.label}${spec.required?' *':''}`,fields[spec.name]??'',value=>setFields(previous=>({...previous,[spec.name]:value})),spec.inputMode==='numeric')}</View>)}
            {button('Save recipient',()=>void run(async()=>{
              const normalized=Object.fromEntries(BENEFICIARY_FIELD_SPECS[accountType].map(spec=>{const value=(fields[spec.name]??'').trim();return [spec.name,spec.normalize==='digits'?value.replace(/\D/g,''):spec.normalize==='upper'?value.replace(/[\s-]/g,'').toUpperCase():value];}));
              const result=await createBeneficiary(owner,{displayName:displayName.trim(),legalName:legalName.trim()||undefined,countryCode:country,currency,accountType,fields:normalized});
              if(current()){setRecipientId(result.beneficiary.id);setEditingRecipient(false);await refresh();}
            }),!displayName.trim()||BENEFICIARY_FIELD_SPECS[accountType].some(spec=>spec.required&&!fields[spec.name]?.trim()))}
          </View>}
          <Text style={{color:colors.textPrimary}}>Source balance</Text>
          <View style={{gap:Space.xs}}>{pockets.map(p=><View key={p.currency}>{button(`${source===p.currency?'✓ ':''}${p.currency} · ${formatMinorAmount(p.balanceMinor,p.currency)}`,()=>{setSource(p.currency);setReview(null);},p.balanceMinor<=0)}</View>)}</View>
          {input('Amount to send',amount,value=>{setAmount(value);setReview(null);},true)}
          {button('Review transfer',()=>void run(async()=>{
            if(!selected)throw new Error('Choose a recipient.');
            const minor=decimalToMinor(amount,source),pocket=pockets.find(p=>p.currency===source);
            if(BigInt(minor)<=0n||!pocket||BigInt(minor)>BigInt(pocket.balanceMinor))throw new Error('Enter an amount within the available source balance.');
            const quote=source!==selected.currency?(await createFxQuote({sourceCurrency:source,targetCurrency:selected.currency,fixedSide:'source',amountMinor:minor,idempotencyKey:randomUUID()})).quote:null;
            if(!current())return;
            setReview({name:selected.displayName,quote,command:{beneficiaryId:selected.id,idempotencyKey:randomUUID(),...(quote?{quoteId:quote.id}:{sourceCurrency:source,sourceAmountMinor:minor})}});
          }),!selected||!amount||!recoveryLoaded)}
          {review&&<View style={{gap:Space.sm}}><Text style={{color:colors.textPrimary}}>To {review.name} · {review.quote?`${formatMinorAmount(review.quote.sourceAmountMinor,review.quote.sourceCurrency)} → ${formatMinorAmount(review.quote.targetAmountMinor,review.quote.targetCurrency)} · Fee ${formatMinorAmount(review.quote.feeMinor,review.quote.feeCurrency)} · Rate ${review.quote.customerRate} · Expires ${review.quote.expiresAt}`:`${amount} ${source}`}</Text>{button('Authenticate and send',()=>void run(async()=>{if(review.quote&&Date.parse(review.quote.expiresAt)<=Date.now())throw new Error('Quote expired. Review again before sending.');await send(review.command);}))}</View>}
        </>}
        {receipt&&<Text accessibilityRole="alert" style={{color:colors.textPrimary}}>Transfer {receipt.id}: {receipt.state}. {formatMinorAmount(receipt.sourceAmountMinor,receipt.sourceCurrency)} → {formatMinorAmount(receipt.targetAmountMinor,receipt.targetCurrency)}{receipt.failureMessage?` · ${receipt.failureMessage}`:''}</Text>}
        <Text style={{color:colors.textPrimary}}>Transfer history</Text>
        {button('Refresh history',()=>void run(refresh))}
        {transfers.data?.map(transfer=><View key={transfer.id} style={{gap:Space.xs}}><Text style={{color:colors.textPrimary}}>{transfer.id} · {transfer.state} · {formatMinorAmount(transfer.targetAmountMinor,transfer.targetCurrency)}{transfer.failureMessage?` · ${transfer.failureMessage}`:''}</Text>{TRANSFER_CANCELLABLE_STATES.has(transfer.state)&&button('Cancel transfer',()=>Alert.alert('Cancel transfer?','The server will check whether cancellation is still allowed.',[{text:'Keep transfer',style:'cancel'},{text:'Cancel transfer',style:'destructive',onPress:()=>void run(async()=>{const result=await cancelTransfer(transfer.id);if(current()){setReceipt(result.transfer);await refresh();}})}]))}</View>)}
      </>}
    </ScrollView>
  </FlagshipScreen>;
}
