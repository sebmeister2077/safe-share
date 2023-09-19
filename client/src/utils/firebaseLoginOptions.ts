import { $ } from '@builder.io/qwik';
import { type FirebaseOptions, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

export const getFirebase = $(function () {
    const config: FirebaseOptions = {
        apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY,
        appId: import.meta.env.PUBLIC_FIREBASE_APP_ID,
        authDomain: import.meta.env.PUBLIC_FIREBASE_AUTH_DOMAIN,
        measurementId: import.meta.env.PUBLIC_FIREBASE_MEASUREMENT_ID,
        projectId: import.meta.env.PUBLIC_FIREBASE_PROJECT_ID,
        messagingSenderId: import.meta.env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
        storageBucket: import.meta.env.PUBLIC_FIREBASE_STORAGE_BUCKET,
    };
    console.log(config);
    const app = initializeApp(config);
    const auth = getAuth(app);
    return { app, auth };
});
