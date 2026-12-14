// forgot-email.js
const {
  DEFAULT_ACCENT,
  accentTextColor,
  adjustColor,
} = require('./color-utils');

// Email clients don't support CSS variables, so the design palette
// (src/styles/shared/tokens.css) is repeated here as plain values.
const EMAIL_COLORS = {
  background: '#0c0d0f', // obsidian
  surface: '#15171b', // graphite
  raised: '#24272d', // blackened steel
  text: '#e9e8e5', // porcelain
  textMuted: '#adb3be', // silver
  accent: DEFAULT_ACCENT,
  accentHover: adjustColor(DEFAULT_ACCENT, -30),
  accentText: accentTextColor(DEFAULT_ACCENT),
};

const composeForgotPasswordEmail = (userEmail, resetUrl) => {
  const textContent = `A password reset has been requested for your account.

Click here to reset your password: ${resetUrl}

If you did not request this, ignore this email and your password will remain unchanged.
`;

  // HTML version with styling matching the app's theme
  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: Inter, Arial, sans-serif;
      background-color: ${EMAIL_COLORS.background};
      color: ${EMAIL_COLORS.text};
      margin: 0;
      padding: 0;
    }
    .container {
      max-width: 600px;
      margin: 0 auto;
      background-color: ${EMAIL_COLORS.surface};
      border: 1px solid ${EMAIL_COLORS.raised};
    }
    .header {
      background-color: ${EMAIL_COLORS.surface};
      padding: 30px;
      text-align: center;
      border-bottom: 1px solid ${EMAIL_COLORS.raised};
    }
    .title {
      font-size: 28px;
      color: ${EMAIL_COLORS.accent};
      font-weight: bold;
      margin: 0;
      letter-spacing: 2px;
    }
    .content {
      padding: 40px 30px;
    }
    .message {
      font-size: 16px;
      line-height: 1.6;
      margin-bottom: 30px;
    }
    .button-wrapper {
      text-align: center;
      margin: 30px 0;
    }
    .reset-button {
      display: inline-block;
      background-color: ${EMAIL_COLORS.accent};
      color: ${EMAIL_COLORS.accentText};
      padding: 15px 40px;
      text-decoration: none;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 1px;
      border-radius: 2px;
      transition: background-color 0.3s;
    }
    .reset-button:hover {
      background-color: ${EMAIL_COLORS.accentHover};
    }
    .footer {
      padding: 20px 30px;
      text-align: center;
      font-size: 14px;
      color: ${EMAIL_COLORS.textMuted};
      border-top: 1px solid ${EMAIL_COLORS.raised};
    }
    .signature {
      margin-top: 30px;
      font-style: italic;
      color: ${EMAIL_COLORS.textMuted};
    }
    .url-fallback {
      margin-top: 20px;
      padding: 15px;
      background-color: ${EMAIL_COLORS.raised};
      border-radius: 2px;
      word-break: break-all;
      font-family: 'JetBrains Mono', Consolas, monospace;
      font-size: 12px;
      color: ${EMAIL_COLORS.textMuted};
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 class="title">SuShe Online</h1>
      <p style="color: ${EMAIL_COLORS.textMuted}; margin: 10px 0 0 0;">Password Reset Request</p>
    </div>
    
    <div class="content">
      <p class="message">
        We received a request to reset the password for your SuShe Online account. 
        If you made this request, click the button below to create a new password.
      </p>
      
      <div class="button-wrapper">
        <a href="${resetUrl}" class="reset-button">Reset Password</a>
      </div>
      
      <p style="color: ${EMAIL_COLORS.textMuted}; font-size: 14px;">
        If you did not request this password reset, please ignore this email 
        and your password will remain unchanged.
      </p>
      
      <p style="color: ${EMAIL_COLORS.textMuted}; font-size: 14px;">
        This link will expire in 1 hour for security reasons.
      </p>
      
      <div class="url-fallback">
        <p style="margin: 0 0 5px 0; color: ${EMAIL_COLORS.textMuted}; font-size: 12px;">
          Or copy and paste this URL into your browser:
        </p>
        <p style="margin: 0; color: ${EMAIL_COLORS.accent};">${resetUrl}</p>
      </div>
      
      <div class="signature">
        <p>- The SuShe Online Team</p>
      </div>
    </div>
    
    <div class="footer">
      <p style="margin: 0;">
        This is an automated message. Please do not reply to this email.
      </p>
    </div>
  </div>
</body>
</html>
  `;

  // Return email configuration object
  return {
    to: userEmail,
    from: process.env.EMAIL_FROM || 'magnus@overli.dev',
    subject: 'SuShe Online - Password Reset',
    text: textContent,
    html: htmlContent,
  };
};

module.exports = { composeForgotPasswordEmail };
