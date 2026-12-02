// Los tipos de Expo, entre ellos los de los archivos .css (`*.module.css` y `@/global.css`).
// Expo los trae en expo-env.d.ts, que arma cada máquina y git ignora: sin este archivo, la
// revisión de GitHub no los tenía y fallaba (2/12/2026). Apunta a lo mismo que expo-env.d.ts:
// tener los dos no duplica nada.
/// <reference types="expo/types" />
