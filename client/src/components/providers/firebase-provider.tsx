import { type NoSerialize, Slot, component$, createContextId, useContext, useContextProvider, useStore } from '@builder.io/qwik';
import { type FirebaseApp } from 'firebase/app';
import { type Auth } from 'firebase/auth';

export type FirebaseCtx = NoSerialize<{
    auth: Auth;
    app: FirebaseApp;
}>;
const FirebaseContext = createContextId<{ firebase: FirebaseCtx | null }>('firebase-context');
export default component$(() => {
    const firebaseObject = useStore<{ firebase: FirebaseCtx | null }>({ firebase: null });

    useContextProvider(FirebaseContext, firebaseObject);

    return <Slot />;
});

export function useFirebaseContext() {
    const context = useContext(FirebaseContext);
    console.log('🚀 ~ file: firebase-provider.tsx:20 ~ useFirebaseContext ~ context:', context);
    if (context.firebase === undefined) throw new Error('useFirebaseContext must be used within a FirebaseContextProvider');
    return context.firebase;
}
