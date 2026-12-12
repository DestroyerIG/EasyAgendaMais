import express from 'express';
// @ts-ignore
import {
	register,
	login,
	refreshAccessToken,
	logout,
	me,
	verifyEmail,
	verifyEmailSession,
	confirmSignup,
	resendVerification,
	confirmarEmail,
	esqueciSenha,
	redefinirSenha,
	registerSchema,
	loginSchema,
	verifyEmailSchema,
	verifyEmailSessionSchema,
	resendVerificationSchema,
	confirmarEmailSchema,
	esqueciSenhaSchema,
	redefinirSenhaSchema,
	oauthSessao,
	oauthCompletar,
	oauthSessaoSchema,
	oauthCompletarSchema,
} from '../controllers/authController.js';
// @ts-ignore
import { validate } from '../middleware/validate.js';
// @ts-ignore
import { authMiddleware } from '../middleware/auth.js';
import { limitesCadastro, limitesCodigo, limitesEnvioEmail, limitesGoogle, limitesLogin } from '../modules/authProprio/limites.js';
import { callbackGoogle, completarCadastroGoogle, dadosCadastroGoogle, inicioGoogle } from '../modules/authProprio/google.controller.js';
import { googleCadastroSchema, googleCallbackSchema, googleCompletarSchema, googleInicioSchema } from '../validators/schemas/authSchemas.js';

const router = express.Router();

router.post('/register', ...limitesCadastro, validate({ body: registerSchema }), register);
router.post('/login', ...limitesLogin, validate({ body: loginSchema }), login);

// Login próprio (sem Supabase Auth): códigos de uso único mandados por e-mail.
router.post('/confirmar-email', ...limitesCodigo, validate({ body: confirmarEmailSchema }), confirmarEmail);
router.post('/reenviar-confirmacao', ...limitesEnvioEmail, validate({ body: resendVerificationSchema }), resendVerification);
router.post('/esqueci-senha', ...limitesEnvioEmail, validate({ body: esqueciSenhaSchema }), esqueciSenha);
router.post('/redefinir-senha', ...limitesCodigo, validate({ body: redefinirSenhaSchema }), redefinirSenha);

// Login com Google (OAuth com PKCE). Chamadas pelo BFF do site, que faz os redirecionamentos.
router.post('/google/inicio', ...limitesGoogle, validate({ body: googleInicioSchema }), inicioGoogle);
router.post('/google/callback', ...limitesGoogle, validate({ body: googleCallbackSchema }), callbackGoogle);
router.post('/google/cadastro', ...limitesGoogle, validate({ body: googleCadastroSchema }), dadosCadastroGoogle);
router.post('/google/completar', ...limitesCadastro, validate({ body: googleCompletarSchema }), completarCadastroGoogle);

// Antigas, do Supabase Auth: saem junto com as telas que as usam (etapa 6 do plano).
router.get('/verify-email', validate({ query: verifyEmailSchema }), verifyEmail);
router.post('/verify-email-session', validate({ body: verifyEmailSessionSchema }), verifyEmailSession);
router.post('/confirm', validate({ body: verifyEmailSessionSchema }), confirmSignup);
router.post('/resend-verification', ...limitesEnvioEmail, validate({ body: resendVerificationSchema }), resendVerification);
router.post('/oauth/sessao', validate({ body: oauthSessaoSchema }), oauthSessao);
router.post('/oauth/completar', validate({ body: oauthCompletarSchema }), oauthCompletar);

router.post('/refresh', refreshAccessToken);
router.post('/logout', logout);
router.get('/me', authMiddleware, me);

export default router;
