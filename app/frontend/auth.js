import { mount } from 'svelte';
import Auth from './Auth.svelte';
const target = document.getElementById('auth');
mount(Auth, { target, props: { ...target.dataset } });
