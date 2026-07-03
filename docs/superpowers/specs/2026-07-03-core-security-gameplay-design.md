# Nuevo Talentum — Core Security & Gameplay Batch Design (2026-07-03)

## 1. Objetivo

Definir e implementar un primer lote centrado en reglas de seguridad y flujo jugable base, separándolo del rediseño visual pesado del Capitán.

Este lote corrige:
- Seguridad de acceso y reinicio de sesión entre partidas
- Asignación automática de equipos desde un pool común
- Privacidad de validación para decisiones del Capitán
- Envío por lotes del Capitán
- Aleatoriedad real sin repetición de términos
- Ajustes de Atbash y comportamiento de fin de partida

## 2. Alcance por fases

### Spec 1 (este documento, implementar ahora)

1. Pool de jugadores sin elección manual de equipo
2. Split 50/50 al iniciar partida
3. Página de admin bloqueada por completo hasta autenticación
4. Capitán sin ver correcto/incorrecto antes de decidir
5. Envío de decisiones en lote por parte del Capitán
6. Diccionario de términos telecom/ciber traducidos al español (sin traducir tokens técnicos no traducibles)
7. Deck global aleatorio sin repetición durante la partida
8. Palabra master override: `REQUESONDEPOLLA` (aceptada siempre)
9. Al terminar partida: pantalla de resultado 6s y luego reset+redirect a inicio para no-admin
10. Atbash auto-escritura por clic de letras; sin dial de César en modo Atbash

### Spec 2 (siguiente batch, fuera de este alcance)

1. Rediseño estético fuerte de Capitán (look “ataque brute-force”)
2. Animación de paquetes entrando a servidor/cilindro
3. Rediseño “más divertido” de Vigenère

## 3. Requisitos funcionales

### FR-1: Pool de jugadores y reparto 50/50

1. El jugador no elige equipo al registrarse.
2. Todos los jugadores entran en un pool pendiente.
3. Al `admin:start`, servidor mezcla el pool y asigna 50/50 entre Alpha/Omega (diferencia máxima de 1).
4. La asignación se mantiene durante la partida.

### FR-2: Bloqueo total de admin sin autenticación

1. `/admin` muestra únicamente compuerta de autenticación.
2. Tabs, controles y paneles quedan ocultos/deshabilitados hasta `admin:authenticated`.
3. Cualquier acción admin sin auth responde error explícito.

### FR-3: Privacidad de validación en Capitán

1. Candidatos recibidos por Capitán no incluyen bandera de corrección previa.
2. Capitán solo ve metadatos neutrales (agente, equipo, texto enviado).
3. La corrección se revela únicamente después de enviar decisión.

### FR-4: Decisión por lotes del Capitán

1. Capitán puede seleccionar múltiples candidatos y marcar decisión por candidato.
2. Envío único `captain:review_batch`.
3. Servidor procesa cada decisión y devuelve resultados por elemento.
4. Solo aprobaciones válidas aumentan progreso del equipo.

### FR-5: Diccionario y aleatoriedad

1. Sustituir fuente actual por términos telecom/ciber (traducidos a español donde aplique).
2. Deck global por partida (compartido por ambos equipos) mezclado aleatoriamente.
3. Sin repetición de términos dentro de una partida hasta agotar deck.

### FR-6: Master override de pruebas

1. Si respuesta normalizada es `REQUESONDEPOLLA`, se considera válida para cualquier paquete activo.
2. Debe seguir el mismo pipeline normal de progreso/eventos.

### FR-7: Atbash UX corregido

1. En modo Atbash no aparece control de César.
2. Al pulsar una letra del ciphertext, se autocompleta la letra mapeada correspondiente en el plaintext objetivo.
3. El usuario construye el mensaje haciendo clic, sin memorizar manualmente mapping.

### FR-8: Fin de partida y reset de usuarios no-admin

1. Al ganar una facción, estado global pasa a `ended`.
2. Jugadores no-admin ven pantalla ganador/perdedor durante 6s.
3. Tras 6s, cliente no-admin limpia token/estado local y redirige a `/`.
4. Admin permanece en panel con resumen final.

## 4. Arquitectura y flujo de datos

### 4.1 Registro y equipos

- `player:register` crea usuario en pool sin equipo fijo.
- En `admin:start`:
  - Validar mínimos de jugadores
  - Aleatorizar pool
  - Asignar equipos 50/50
  - Reasignar rooms de socket por equipo/rol
  - Emitir sync actualizado

### 4.2 Pipeline de envíos de agentes y revisión de Capitán

- Agente envía respuesta una sola vez para su paquete.
- Servidor valida internamente (incluyendo override), pero:
  - No envía “correcto/incorrecto” al Capitán antes de decidir
  - Publica candidato neutral
- Capitán envía lote de decisiones
- Servidor responde por ítem: accepted/rejected + outcome post-decisión

### 4.3 Deck global no repetido

- Inicializar deck barajado al inicio de partida.
- Extracción por `shift()` del deck global.
- Si deck vacío, política explícita (bloqueo de nuevos paquetes + aviso admin).

### 4.4 End-state no-admin

- En evento `game:ended`, field/captain aplican vista de resultado según equipo.
- Timer cliente de 6s:
  - `setStoredToken(null)`
  - limpiar estado UI local
  - `location.replace('/')`

## 5. Manejo de errores

1. Batch mal formado: error explícito con detalle por índice.
2. Decisión sobre candidato inexistente o ya resuelto: error explícito.
3. Acción admin sin auth: error explícito + no-op seguro.
4. Deck agotado: error/aviso explícito, no comportamiento silencioso.

## 6. Estrategia de pruebas

1. **Integración**
   - Split 50/50 al iniciar
   - Capitán no ve corrección antes de decidir
   - Batch review procesa múltiples candidatos
   - Override `REQUESONDEPOLLA` funciona siempre
   - Fin de partida resetea no-admin tras 6s
2. **Frontend**
   - Admin gate ocultando paneles pre-auth
   - Atbash sin dial de César y auto-escritura al clic
   - Pantallas winner/loser + redirect post-timer
3. **Juego/packets**
   - Deck global aleatorio sin repetición
   - Fuente de términos telecom/ciber traducidos

## 7. Decisiones explícitas

1. La aleatoriedad se valida por no-repetición y mezcla del deck, no por distribución probabilística perfecta.
2. El override de testing queda activo por decisión de producto para QA rápida.
3. Vigenère “más divertido” se pospone al Spec 2; idea inicial propuesta: “modo crib-drag” con pistas progresivas por columnas.
