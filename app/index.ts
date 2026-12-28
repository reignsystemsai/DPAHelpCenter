import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';
import App from './App';
import Leve from './Leve';

registerRootComponent(Platform.OS === 'web' && new URLSearchParams(globalThis.location?.search || '').has('desk') ? Leve : App);
