// Generate a narrowly scoped SQL file for an authorized D1 operator.
// This tool does not contact a bank or claim a receipt was verified.
const [action,mode,reference,amount,receipt,...rest]=process.argv.slice(2);
if(rest.length||!["confirm","cancel"].includes(action)||!["test","bank"].includes(mode)||!/^ALT[A-F0-9]{12}$/.test(reference||"")||
 !/^(1000|1500|1650|2000|2150)$/.test(amount||"")||(action==="confirm"&&!/^[A-Za-z0-9_-]{8,80}$/.test(receipt||""))||(action==="cancel"&&receipt!==undefined)){
 console.error("Usage: node order-sql.mjs confirm|cancel test|bank ALTxxxxxxxxxxxx AMOUNT [VERIFIED_RECEIPT_REF]");process.exit(2);
}
const condition="reference='"+reference+"' AND mode='"+mode+"' AND amount="+amount+" AND status='pending'";
const set=action==="confirm"?"status='paid', paid_at=CAST(strftime('%s','now') AS INTEGER)*1000, receipt_ref='"+receipt+"'":"status='cancelled'";
console.log("UPDATE orders SET "+set+" WHERE "+condition+(action==="cancel"?"":" AND expires_at > CAST(strftime('%s','now') AS INTEGER)*1000")+";");
console.log("SELECT reference,mode,amount,status,paid_at,receipt_ref FROM orders WHERE reference='"+reference+"';");
