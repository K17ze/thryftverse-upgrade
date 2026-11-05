'use client';
import {useEffect,useState} from 'react';
export function FixturePersistenceNotice(){
  const [ephemeral,setEphemeral]=useState(false);
  useEffect(()=>{const show=()=>setEphemeral(true);window.addEventListener('thryft.fixture-persistence-unavailable',show);return()=>window.removeEventListener('thryft.fixture-persistence-unavailable',show);},[]);
  return ephemeral?<p role="alert" className="bg-warning-subtle px-4 py-2 text-caption text-warning-text">Demo storage is unavailable. Changes in this preview will be lost when the page is closed.</p>:null;
}
