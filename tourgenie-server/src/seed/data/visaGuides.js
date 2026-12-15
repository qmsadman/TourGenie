// FR-25 — Seeded official visa guidance entries.
//
// Covers the core Bangladesh <-> Thailand corridor plus general foreign visitors
// to Bangladesh, with authentic government portal URLs per SRS §4.14.1.

export const visaGuides = [
  {
    destination_country_code: "TH",
    destination_country_name: "Thailand",
    nationality_code: "BD",
    nationality_name: "Bangladesh",
    visa_required: "e_visa",
    visa_types: [
      "Tourist Visa (TR — Single Entry)",
      "Tourist Visa (TR — Multiple Entry)",
    ],
    summary:
      "Bangladeshi passport holders require a visa to visit Thailand and apply online through the Royal Thai Government's official Thai e-Visa portal. Passports are not submitted physically; the fee is settled through the Royal Thai Embassy Dhaka's designated bank channel.",
    steps: [
      {
        step_number: 1,
        title: "Create an account on Thai e-Visa",
        description:
          "Register on the official Royal Thai Government portal (thaievisa.go.th) and select Royal Thai Embassy, Dhaka as the processing mission.",
      },
      {
        step_number: 2,
        title: "Complete the application and upload documents",
        description:
          "Fill in your personal, passport and travel details, and upload clear scans of your passport bio page, recent photo, flight itinerary, hotel booking and bank statement. Do not submit your physical passport.",
      },
      {
        step_number: 3,
        title: "Pay the visa fee via the designated bank channel",
        description:
          "Follow the portal's payment instructions for the Royal Thai Embassy Dhaka's designated bank payment channel and retain the payment receipt.",
      },
      {
        step_number: 4,
        title: "Wait for embassy processing (~10 working days)",
        description:
          "Track your application status in your Thai e-Visa dashboard. Standard processing typically takes about 10 working days from payment confirmation.",
      },
      {
        step_number: 5,
        title: "Download and print your e-Visa confirmation",
        description:
          "Once approved, download the e-Visa confirmation PDF sent by email/portal and carry a printed copy alongside your passport when boarding and arriving in Thailand.",
      },
    ],
    documents_required: [
      "Passport valid for at least 6 months from entry date (bio page scan)",
      "Recent passport-size colour photograph (taken within 6 months)",
      "Confirmed round-trip flight itinerary",
      "Confirmed hotel reservation or accommodation proof covering the stay",
      "Recent bank statement (last 6 months) showing sufficient travel funds",
      "Employment / student / business proof (NOC, trade licence or student ID)",
    ],
    indicative_fee: 5000,
    fee_currency: "BDT",
    fee_note:
      "Indicative tourist single-entry fee in BDT (~5,000 BDT equivalent); confirm the exact current fee and bank charges on thaievisa.go.th before paying.",
    processing_time: "About 10 working days",
    validity: "3 months from issue (up to 60 days stay per entry)",
    payment_method:
      "Paid through the Royal Thai Embassy Dhaka's designated bank channel (no cash or third-party agent fee through TourGenie).",
    official_url: "https://www.thaievisa.go.th",
    authorized_agency: false,
    authorized_agency_name: "",
    source_url: "https://www.thaievisa.go.th",
    notes:
      "Your physical passport is not submitted under the Thai e-Visa process. Confirm all document and fee requirements directly on the official portal before applying.",
    last_verified_days_ago: 2,
    is_published: true,
    is_active: true,
  },
  {
    destination_country_code: "BD",
    destination_country_name: "Bangladesh",
    nationality_code: "TH",
    nationality_name: "Thailand",
    visa_required: "on_arrival",
    visa_types: [
      "Tourist Visa (Online via DIP Bangladesh)",
      "Visa on Arrival (VoA — Eligible Airports/Ports)",
    ],
    summary:
      "Thai passport holders visiting Bangladesh for tourism can apply in advance via the Department of Immigration and Passports online portal (visa.gov.bd) or pre-register for Visa on Arrival through Bangladesh Special Branch (voa.specialbranch.gov.bd).",
    steps: [
      {
        step_number: 1,
        title: "Choose Visa on Arrival or Advance Embassy Visa",
        description:
          "Verify whether your entry port supports Visa on Arrival (VoA) for short tourist stays, or apply in advance through the nearest Bangladesh Mission.",
      },
      {
        step_number: 2,
        title: "Submit your online form on the official portal",
        description:
          "Pre-apply on Special Branch's official VoA portal (voa.specialbranch.gov.bd) or complete the advance visa form on visa.gov.bd and print the submission receipt.",
      },
      {
        step_number: 3,
        title: "Prepare arrival documents and visa fee",
        description:
          "Carry your valid passport (6+ months validity), return flight ticket, hotel booking in Bangladesh and USD cash/card for the official VoA fee at the airport counter.",
      },
      {
        step_number: 4,
        title: "Complete immigration verification on arrival",
        description:
          "Present your printed pre-application, supporting documents and fee receipt at the Visa on Arrival desk upon landing in Dhaka (DAC) or other designated ports.",
      },
    ],
    documents_required: [
      "Passport valid for at least 6 months on arrival",
      "Printed online application confirmation (voa.specialbranch.gov.bd or visa.gov.bd)",
      "Confirmed return or onward air ticket",
      "Confirmed hotel reservation or invitation letter with host address in Bangladesh",
      "Proof of sufficient funds for the stay (typically USD 500 equivalent)",
    ],
    indicative_fee: 6200,
    fee_currency: "BDT",
    fee_note:
      "Indicative ~USD 51 equivalent (~6,200 BDT) plus applicable bank/counter charges; check the exact fee schedule on the official portal.",
    processing_time: "On arrival (with prior online registration) or 5–7 working days via embassy",
    validity: "Up to 30 days (Visa on Arrival, single entry)",
    payment_method:
      "Official VoA counter at designated Bangladeshi ports of entry or via the Bangladesh Embassy/Mission payment channel for advance visas.",
    official_url: "https://voa.specialbranch.gov.bd",
    authorized_agency: false,
    authorized_agency_name: "",
    source_url: "https://www.visa.gov.bd",
    notes:
      "For longer stays or advance embassy stamping, apply through https://www.visa.gov.bd and submit the printed form to the Bangladesh Embassy in Bangkok.",
    last_verified_days_ago: 2,
    is_published: true,
    is_active: true,
  },
  {
    destination_country_code: "BD",
    destination_country_name: "Bangladesh",
    nationality_code: "*",
    nationality_name: "Foreign Visitors (All Other Nationalities)",
    visa_required: "yes",
    visa_types: [
      "Tourist Visa (T)",
      "Visa on Arrival (where eligible via Special Branch)",
    ],
    summary:
      "Foreign nationals travelling to Bangladesh apply online through the Department of Immigration and Passports (DIP) official portal (visa.gov.bd) and submit the printed application to a Bangladesh Embassy or High Commission. Eligible nationalities arriving by air may also pre-register for Visa on Arrival at voa.specialbranch.gov.bd.",
    steps: [
      {
        step_number: 1,
        title: "Complete the online Machine Readable Visa form",
        description:
          "Fill out the official Bangladesh online visa application at visa.gov.bd, upload your photo, and select your nearest Bangladesh Embassy or High Commission.",
      },
      {
        step_number: 2,
        title: "Print the application and gather supporting papers",
        description:
          "Download and print the completed PDF application form along with your passport, photographs, hotel booking and travel itinerary.",
      },
      {
        step_number: 3,
        title: "Submit and pay the visa fee at the Bangladesh Mission",
        description:
          "Submit your application package and pay the official visa fee as instructed by the selected Bangladesh Embassy or High Commission (or check VoA eligibility at voa.specialbranch.gov.bd).",
      },
      {
        step_number: 4,
        title: "Collect your passport with visa before departure",
        description:
          "Track your application on visa.gov.bd and verify all visa dates and entry type once issued.",
      },
    ],
    documents_required: [
      "Original passport valid for at least 6 months with blank visa pages",
      "Printed copy of completed visa.gov.bd application form",
      "Two recent passport-size photographs",
      "Confirmed hotel booking or local host invitation letter",
      "Round-trip flight itinerary",
    ],
    indicative_fee: 0,
    fee_currency: "USD",
    fee_note:
      "Fee varies by passport nationality (reciprocal schedule); confirm exact fee on visa.gov.bd and your local Bangladesh Mission.",
    processing_time: "Typically 5–10 working days at the Bangladesh Mission",
    validity: "Typically 30–90 days depending on nationality and approval",
    payment_method:
      "Official fee channel designated by the Bangladesh Embassy / High Commission (or airport VoA desk if eligible).",
    official_url: "https://www.visa.gov.bd",
    authorized_agency: false,
    authorized_agency_name: "",
    source_url: "https://voa.specialbranch.gov.bd",
    notes:
      "Eligible travellers qualifying for Visa on Arrival can pre-apply at https://voa.specialbranch.gov.bd before flying.",
    last_verified_days_ago: 2,
    is_published: true,
    is_active: true,
  },
];

export default visaGuides;
