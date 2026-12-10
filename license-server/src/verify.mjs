// Reference verifier for ALTOS client integration (Web Crypto).
// Trust keys must be pinned in the OS, not downloaded from an untrusted response.
const enc=new TextEncoder();
const dec=new TextDecoder("utf-8",{fatal:true});
function decode(s){
 if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error("bad encoding");
 return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
}
export async function verifyCertificate(token,{trustedKeys,mode,deviceSecret,now=Date.now()}){
 if(!["test","bank"].includes(mode)||typeof deviceSecret!=="string"||!/^[a-f0-9]{64}$/.test(deviceSecret)||!Number.isFinite(now))throw Error("invalid configuration");
 if(typeof token!=="string"||token.length>4096)throw Error("bad certificate");
 const parts=token.split(".");
 if(parts.length!==3)throw Error("bad certificate");
 const [h,p,s]=parts,header=JSON.parse(dec.decode(decode(h)));
 if(header.alg!=="ES256"||header.typ!=="JWT"||typeof header.kid!=="string"||!Object.hasOwn(trustedKeys,header.kid))throw Error("untrusted signing key");
 const jwk=trustedKeys[header.kid];
 if(jwk.kty!=="EC"||jwk.crv!=="P-256"||jwk.d)throw Error("invalid public key");
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
 const sig=decode(s);
 if(sig.length!==64||!(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,sig,enc.encode(h+"."+p))))throw Error("invalid signature");
 const claims=JSON.parse(dec.decode(decode(p)));
 const dh=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(deviceSecret))),x=>x.toString(16).padStart(2,"0")).join("");
 const t=Math.floor(now/1000);
 if(claims.iss!=="ALTOS License Server:"+mode||claims.aud!=="ALTOS OS"||claims.mode!==mode||claims.deviceHash!==dh||claims.perpetual!==true||!["standard","pro","screator"].includes(claims.edition)||typeof claims.sub!=="string"||!/^ALT[0-9A-F]{12}$/.test(claims.sub)||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat>t+300||claims.exp<=t||claims.exp-claims.iat!==30*86400||!Number.isSafeInteger(claims.supportUntil))throw Error("invalid or expired certificate");
 return claims;
}
