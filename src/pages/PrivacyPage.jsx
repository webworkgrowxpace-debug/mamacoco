import { site } from '../data/site'
import { Link } from '../lib/router'
import { whatsappUrl } from '../lib/order'

// Keep this in step with what the server really stores and sends out.
export function PrivacyPage() {
  const phone = `+${site.whatsapp.slice(0, 2)} ${site.whatsapp.slice(2)}`
  const chat = <a href={whatsappUrl('Hello Mama Coco! I have a question about my personal details.')} target="_blank" rel="noreferrer">WhatsApp {phone}</a>
  return (
    <div className="mc-page mc-page-text">
      <Link className="mc-link" to="/">← Back to Mama Coco</Link>
      <article className="mc-card mc-text">
        <h1>Privacy Policy</h1>
        <p className="fine">Last updated: 31 December 2026</p>
        <p>{site.address[0]} runs this website from a home kitchen in Kerala, India. This page says which personal details we keep, why, and how to have them removed.</p>

        <h2>What we keep</h2>
        <ul>
          <li><strong>Your account:</strong> name, email address, WhatsApp number and saved addresses. Your password is stored scrambled, so we cannot read it.</li>
          <li><strong>Your orders:</strong> what you bought, the delivery name, phone number, email and address, any note you add, and whether it is paid.</li>
          <li><strong>Your reviews:</strong> the rating, your words and your account name. These are shown publicly on the snack’s page.</li>
          <li><strong>Sign-in safety:</strong> one-time codes and records of sign-in attempts, stored scrambled and used to stop misuse.</li>
        </ul>
        <p>Card, UPI and bank details go directly to Razorpay. We never see or store them.</p>

        <h2>Why we use it</h2>
        <p>To take payment, pack and deliver your order, send you sign-in codes and order updates by WhatsApp or email, and answer your questions. We do not sell your details.</p>

        <h2>Who else receives it</h2>
        <ul>
          <li><strong>Razorpay</strong>, to take online payments.</li>
          <li><strong>Shiprocket and its couriers</strong>, to deliver your parcel.</li>
          <li><strong>WhatsApp (Meta)</strong>, to send codes and order messages, and to receive the messages you send us there.</li>
          <li><strong>Hostinger</strong>, which hosts this website and its database.</li>
        </ul>
        <p>Each gets only what it needs for that job. We may also share details when the law requires it.</p>

        <h2>Cookies</h2>
        <p>We use cookies only to keep you signed in and to recognise a browser you have used before. Your snackBox and delivery details are also remembered in your own browser. We do not use advertising or tracking cookies. Razorpay may set its own cookies when you pay.</p>

        <h2>How long we keep it</h2>
        <p>We keep your account until you ask us to delete it. We keep order records for as long as we need them for accounts, tax and complaints.</p>

        <h2 id="delete">See, correct or delete your details</h2>
        <p>Message us on {chat} from the number on your account or order, and tell us what you want. We will first check that the details are yours. We then delete your account, saved addresses and reviews, and keep only the order records the law requires.</p>

        <h2>Contact</h2>
        <address>{site.address.map((line) => <span key={line}>{line}</span>)}<span>{chat}</span></address>
        <p>If this policy changes, we will update this page and its date.</p>
      </article>
    </div>
  )
}
