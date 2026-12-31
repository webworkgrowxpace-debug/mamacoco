import { site } from '../data/site'
import { Link } from '../lib/router'
import { whatsappUrl } from '../lib/order'

const phone = `+${site.whatsapp.slice(0, 2)} ${site.whatsapp.slice(2)}`
const Chat = ({ text = 'Hello Mama Coco! I need help with my order.' }) => <a href={whatsappUrl(text)} target="_blank" rel="noreferrer">WhatsApp {phone}</a>
const Mail = () => <a href={`mailto:${site.email}`}>{site.email}</a>

function Policy({ title, dated = true, children }) {
  return (
    <div className="mc-page mc-page-text">
      <Link className="mc-link" to="/">← Back to Mama Coco</Link>
      <article className="mc-card mc-text">
        <h1>{title}</h1>
        {dated && <p className="fine">Last updated: 31 December 2026</p>}
        {children}
      </article>
    </div>
  )
}

function Terms() {
  return (
    <Policy title="Terms & Conditions">
      <p>This website is run by {site.address[0]}, a home kitchen in Kerala, India. By placing an order you agree to these terms.</p>
      <h2>Our snacks</h2>
      <p>Everything is homemade in small batches, so colour, shape and size can differ a little from the photos. Our kitchen handles nuts, milk, wheat and eggs. If you have an allergy, read the ingredients on the snack’s page and ask us before you order.</p>
      <h2>Prices and payment</h2>
      <p>Prices are in Indian rupees. The delivery fee is added at checkout, before you confirm. You can pay online through Razorpay, or in cash on delivery where the courier offers it.</p>
      <h2>Your order</h2>
      <p>Your order is accepted when we confirm it. If we cannot make or deliver it, or a price was clearly wrong, we will tell you, cancel it and return anything you paid. Please give a correct address and a phone number that works.</p>
      <h2>Your account and reviews</h2>
      <p>Keep your password and sign-in codes to yourself. Reviews must be honest and polite. We may remove one that is abusive or false.</p>
      <h2>Cancellations, refunds and delivery</h2>
      <p>See <Link to="/refunds">Cancellation &amp; Refund Policy</Link> and <Link to="/shipping">Shipping Policy</Link>. How we handle your details is in our <Link to="/privacy">Privacy Policy</Link>.</p>
      <h2>Law</h2>
      <p>These terms follow the laws of India. They do not take away any right you have as a consumer. If something goes wrong, please <Link to="/contact">contact us</Link> first so we can put it right.</p>
    </Policy>
  )
}

function Refunds() {
  return (
    <Policy title="Cancellation & Refund Policy">
      <h2>Cancelling an order</h2>
      <p>You can cancel until the courier picks up your parcel. Message us on <Chat text="Hello Mama Coco! I want to cancel my order." /> with your order number. If you paid online, you get the full amount back. After pickup an order cannot be cancelled.</p>
      <h2>Returns</h2>
      <p>Because our snacks are food, we cannot take them back once delivered.</p>
      <h2>Damaged, spoiled, wrong or missing items</h2>
      <p>Message us within 48 hours of delivery with your order number and photos of the snack and its packing. We will send a replacement or refund you for those items, at no cost to you.</p>
      <h2>Parcels that never arrive</h2>
      <p>If the courier loses your parcel, we will send it again or refund you in full.</p>
      <h2>How refunds are paid</h2>
      <p>Refunds for online payments go back to the card, UPI or bank account you paid with. For cash on delivery, we send the refund to your UPI or bank account. Once we approve a refund, it normally reaches you in 5 to 7 working days.</p>
    </Policy>
  )
}

function Shipping() {
  return (
    <Policy title="Shipping Policy">
      <h2>Where we deliver</h2>
      <p>We deliver across India, to every PIN code our courier partners serve. Checkout tells you if yours is not covered. We do not ship outside India.</p>
      <h2>Delivery fee</h2>
      <p>The fee depends on your PIN code and the weight of your parcel. You see it at checkout before you pay.</p>
      <h2>How long it takes</h2>
      <ul>
        <li><strong>Packing and dispatch:</strong> 1 to 3 days after your order is confirmed.</li>
        <li><strong>Delivery:</strong> usually 3 to 7 days after dispatch.</li>
      </ul>
      <p>Holidays, weather or courier problems can add time. If your order is running late, message us and we will check on it.</p>
      <h2>Tracking</h2>
      <p>Once the courier is booked, the tracking number is shown on your order page.</p>
      <h2>If a delivery fails</h2>
      <p>The courier will try to reach you on the phone number you gave. If a parcel comes back because of a wrong address or no answer, message us and we will arrange what to do next. Sending it again may cost another delivery fee.</p>
    </Policy>
  )
}

function Contact() {
  return (
    <Policy title="Contact Us" dated={false}>
      <p>For orders, refunds or anything else, WhatsApp is the quickest way to reach us. Please include your order number if you have one.</p>
      <h2>WhatsApp</h2>
      <p><Chat /></p>
      <h2>Email</h2>
      <p><Mail /></p>
      <h2>Address</h2>
      <address>{site.address.map((line) => <span key={line}>{line}</span>)}</address>
    </Policy>
  )
}

function Privacy() {
  // Keep this in step with what the server really stores and sends out.
  return (
    <Policy title="Privacy Policy">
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
      <p>Message us on <Chat text="Hello Mama Coco! I have a question about my personal details." /> from the number on your account or order, and tell us what you want. We will first check that the details are yours. We then delete your account, saved addresses and reviews, and keep only the order records the law requires.</p>

      <h2>Contact</h2>
      <address>{site.address.map((line) => <span key={line}>{line}</span>)}<span><Chat text="Hello Mama Coco! I have a question about my personal details." /></span><span><Mail /></span></address>
      <p>If this policy changes, we will update this page and its date.</p>
    </Policy>
  )
}

const PAGES = { '/privacy': Privacy, '/terms': Terms, '/refunds': Refunds, '/shipping': Shipping, '/contact': Contact }

export function PolicyPage({ path }) {
  const Page = PAGES[path]
  return <Page />
}
