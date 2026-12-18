function normalizeMobile(number, countryCode = "+91") {
  const digits = String(number || "").replace(/\D/g, "");
  const country = String(countryCode || "+91").replace(/\D/g, "");
  if (country === "91" && /^\d{10}$/.test(digits)) return "91" + digits;
  if (country === "91" && /^91\d{10}$/.test(digits)) return digits;
  throw Object.assign(
    new Error(
      "A valid registered Indian mobile number is required. Please contact the administrator.",
    ),
    { status: 400 },
  );
}

async function sendPhoneOtp(
  mobile,
  otp,
  { env = process.env, fetchImpl = fetch } = {},
) {
  if (!env.SMS_API_KEY || /replace|your_/i.test(env.SMS_API_KEY))
    throw Object.assign(
      new Error(
        "Mobile OTP delivery is not configured. Please contact the administrator.",
      ),
      { status: 503 },
    );
  const url = new URL(
    env.SMS_API_URL || "http://103.225.76.43/sms/user/urlsms.php",
  );
  const message = (
    env.SMS_OTP_TEMPLATE ||
    "Your OTP for mobile number verification on AJIET ERP is {otp}. This OTP is valid for 5 minutes. Do not share it with anyone. - AJIET"
  ).replace("{otp}", otp);
  for (const [key, value] of Object.entries({
    apikey: env.SMS_API_KEY,
    senderid: env.SMS_SENDER_ID || "AJIETM",
    entityid: env.SMS_ENTITY_ID || "1001548548288174180",
    dlttempid: env.SMS_TEMPLATE_ID || "1077104380025273704",
    message,
    dest_mobileno: mobile,
    msgtype: "TXT",
    response: "Y",
  }))
    url.searchParams.set(key, value);
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(20000),
    });
    const result = (await response.text()).trim();
    if (
      !response.ok ||
      !result ||
      /error|invalid|fail|insufficient|denied|balance/i.test(result)
    )
      throw new Error("SMS rejected");
  } catch {
    throw Object.assign(
      new Error("Mobile OTP could not be sent. Please try again."),
      { status: 502 },
    );
  }
}
module.exports = { normalizeMobile, sendPhoneOtp };
