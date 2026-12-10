// scripts/data/typingPassages.js
//
// Starter typing tests added by scripts/seedTypingTests.js — 5 English,
// 5 Hindi, 5 Bengali. Passages are original text written for Testopy.
// Constraints: 150–250 words; numbers written as words (no digits); Hindi
// passages on the Remington GAIL layout avoid ञ/ङ (no key for them there).

const common = { durationSeconds: 600, difficulty: "medium", isActive: true };

const en = (slug, title, examName, targetWpm, passage) => ({
  ...common,
  slug,
  title,
  examName,
  language: "en",
  keyboardLayout: "qwerty",
  targetWpm,
  passAccuracy: 90,
  description: `English typing practice for ${examName}. Type the passage within ten minutes; speed and accuracy are checked word by word, as in the exam.`,
  passage,
});

const hi = (slug, title, examName, keyboardLayout, targetWpm, passage) => ({
  ...common,
  slug,
  title,
  examName,
  language: "hi",
  keyboardLayout,
  targetWpm,
  passAccuracy: 85,
  description: `${examName} के लिए हिन्दी टाइपिंग अभ्यास (${keyboardLayout === "remington_gail" ? "Remington GAIL" : "Inscript"} कीबोर्ड)। दस मिनट में अनुच्छेद टाइप करें; गति और शुद्धता की जाँच परीक्षा की तरह शब्द दर शब्द होती है।`,
  passage,
});

const bn = (slug, title, examName, targetWpm, passage) => ({
  ...common,
  slug,
  title,
  examName,
  language: "bn",
  keyboardLayout: "inscript",
  targetWpm,
  passAccuracy: 85,
  description: `${examName} পরীক্ষার জন্য বাংলা টাইপিং অনুশীলন (Inscript কিবোর্ড)। দশ মিনিটে অনুচ্ছেদটি টাইপ করুন; গতি ও নির্ভুলতা পরীক্ষার মতোই শব্দ ধরে মেলানো হয়।`,
  passage,
});

export const TYPING_SEED = [
  en(
    "english-typing-indian-constitution",
    "English Typing Test – The Constitution of India",
    "SSC CGL / CHSL",
    30,
    "The Constitution of India is the supreme law of the country. It was adopted by the Constituent Assembly on the twenty sixth of November in nineteen forty nine and came into force on the twenty sixth of January in nineteen fifty. Dr. B. R. Ambedkar chaired the drafting committee, and the document was shaped by long debates among members from every part of the nation. The Constitution describes India as a sovereign, socialist, secular and democratic republic. It guarantees fundamental rights such as equality before the law, freedom of speech and expression, and the right to constitutional remedies. At the same time, it reminds every citizen of fundamental duties, including respect for the national flag, protection of public property and the promotion of harmony among all people. The Directive Principles of State Policy guide the government in making laws for social and economic welfare. Over the years, the Constitution has been amended many times to meet new needs, yet its basic structure remains unchanged. It continues to protect the dignity of every person and the unity of the country."
  ),
  en(
    "english-typing-environment",
    "English Typing Test – Protecting Our Environment",
    "WBSSC Group C",
    25,
    "Protecting the environment is one of the most important responsibilities of our time. Forests, rivers, mountains and oceans provide the air we breathe, the water we drink and the food we eat. However, rapid industrial growth, careless use of plastic and the burning of fossil fuels have placed heavy pressure on nature. Rising temperatures are causing glaciers to melt, rainfall to become uncertain and extreme weather events to occur more often. Farmers, fishermen and people living in coastal areas are among the first to feel these changes. The solution does not depend on governments alone. Every household can save electricity, reduce waste and use water carefully. Students can plant trees, carry cloth bags and encourage their families to separate dry and wet waste. Public transport, cycling and walking reduce pollution in crowded cities. Clean energy from the sun and the wind is becoming cheaper every year and can power homes, schools and factories. If each of us makes small changes in daily life, together we can leave a healthier and greener planet for the next generation."
  ),
  en(
    "english-typing-digital-india",
    "English Typing Test – Digital India",
    "Data Entry Operator",
    30,
    "The Digital India programme was launched to transform the country into a digitally empowered society and knowledge economy. Its aim is to make government services available to citizens electronically, improve online infrastructure and increase internet connectivity in rural areas. Today, a farmer in a small village can check crop prices on a mobile phone, a student can attend online classes, and a pensioner can receive money directly in a bank account. Digital payments have made it easy to pay for groceries, electricity bills and train tickets within seconds. Common service centres help people who are not familiar with computers to apply for certificates, scholarships and other benefits. At the same time, the digital world brings new challenges. Citizens must protect their passwords, avoid sharing one time codes and be careful about fake messages and fraudulent links. Digital literacy is therefore as important as access to technology. When every citizen can use digital tools safely and confidently, the benefits of technology reach the last person in the queue, and governance becomes faster, cleaner and more transparent."
  ),
  en(
    "english-typing-freedom-struggle",
    "English Typing Test – India's Freedom Struggle",
    "Court Clerk / LDC",
    30,
    "The Indian freedom struggle was a long journey marked by courage, sacrifice and unity. In the early years, leaders such as Dadabhai Naoroji and Gopal Krishna Gokhale raised their voices through petitions and debates. Later, Bal Gangadhar Tilak declared that freedom was our birthright and inspired people across the country. With the arrival of Mahatma Gandhi, the movement reached villages and towns alike. Through non violence and civil disobedience, he showed that ordinary people could stand up against a powerful empire. The Salt March of nineteen thirty became a symbol of peaceful resistance. Revolutionaries such as Bhagat Singh, Chandrashekhar Azad and Subhas Chandra Bose chose a different path, but they shared the same dream of a free nation. Women like Sarojini Naidu and Rani Lakshmibai showed remarkable leadership and bravery. Finally, on the fifteenth of August in nineteen forty seven, India became independent. The freedom we enjoy today reminds us of the countless men and women who gave their lives, and it calls on us to protect democracy and to serve the nation with honesty."
  ),
  en(
    "english-typing-power-of-reading",
    "English Typing Test – The Power of Reading",
    "General Practice",
    25,
    "Reading is a habit that can change the course of a person's life. A good book opens a window to new places, new ideas and new ways of thinking. When we read regularly, our vocabulary grows, our understanding improves and we learn to express ourselves more clearly. For students preparing for competitive examinations, reading newspapers and quality magazines is especially useful. It keeps them informed about current events, improves their comprehension and helps them write better answers. Reading also builds patience and concentration, two qualities that are becoming rare in an age of short videos and constant notifications. Many great leaders, scientists and writers have said that their love of books began in childhood. Parents and teachers can encourage children by reading stories with them, visiting libraries and gifting books on special occasions. Even fifteen minutes of reading every day can make a remarkable difference over a year. In the end, reading is not only a source of knowledge but also a source of joy, comfort and inspiration that stays with us throughout life."
  ),

  hi(
    "hindi-typing-remington-samvidhan",
    "हिन्दी टाइपिंग टेस्ट – भारतीय संविधान (Remington)",
    "SSC (Hindi Typing)",
    "remington_gail",
    20,
    "भारत का संविधान देश का सर्वोच्च कानून है। इसे संविधान सभा ने छब्बीस नवंबर उन्नीस सौ उनचास को अपनाया और छब्बीस जनवरी उन्नीस सौ पचास को यह पूरे देश में लागू हुआ। डॉक्टर भीमराव अंबेडकर प्रारूप समिति के अध्यक्ष थे और उन्होंने इसे तैयार करने में महत्वपूर्ण भूमिका निभाई। संविधान भारत को एक संप्रभु, समाजवादी, धर्मनिरपेक्ष और लोकतांत्रिक गणराज्य घोषित करता है। यह हर नागरिक को समानता, स्वतंत्रता और न्याय का अधिकार देता है। मौलिक अधिकार हमें बोलने, लिखने, धर्म मानने और देश में कहीं भी रहने की आजादी देते हैं। इसके साथ ही संविधान हमें मौलिक कर्तव्यों की भी याद दिलाता है, जैसे राष्ट्रीय ध्वज का सम्मान करना, सार्वजनिक संपत्ति की रक्षा करना और आपसी भाईचारे को बढ़ावा देना। राज्य के नीति निदेशक तत्व सरकार को जनकल्याण के लिए कानून बनाने में मार्गदर्शन देते हैं। समय के साथ संविधान में कई संशोधन हुए हैं, फिर भी इसकी मूल भावना आज भी वैसी ही है। यह दस्तावेज हमारे लोकतंत्र की नींव है और हर भारतीय के सम्मान की रक्षा करता है।"
  ),
  hi(
    "hindi-typing-remington-paryavaran",
    "हिन्दी टाइपिंग टेस्ट – पर्यावरण संरक्षण (Remington)",
    "High Court LDC",
    "remington_gail",
    20,
    "पर्यावरण का संरक्षण आज के समय की सबसे बड़ी आवश्यकता है। पेड़, नदियाँ, पहाड़ और समुद्र हमें स्वच्छ हवा, पीने का पानी और भोजन देते हैं। लेकिन तेजी से बढ़ते उद्योग, प्लास्टिक का अधिक उपयोग और पेड़ों की अंधाधुंध कटाई ने प्रकृति का संतुलन बिगाड़ दिया है। धरती का तापमान लगातार बढ़ रहा है, जिसके कारण ग्लेशियर पिघल रहे हैं और कई स्थानों पर कभी सूखा तो कभी बाढ़ जैसी समस्याएँ सामने आ रही हैं। इसका सबसे अधिक प्रभाव किसानों, मछुआरों और गरीब परिवारों पर पड़ता है। पर्यावरण की रक्षा केवल सरकार की जिम्मेदारी नहीं है, बल्कि हर नागरिक का कर्तव्य है। हमें बिजली और पानी की बचत करनी चाहिए, कचरे को अलग अलग करके फेंकना चाहिए और प्लास्टिक की थैलियों की जगह कपड़े के थैले इस्तेमाल करने चाहिए। विद्यार्थी अपने घर और विद्यालय के आसपास पेड़ लगा सकते हैं। सौर ऊर्जा और पवन ऊर्जा जैसे स्वच्छ साधनों का उपयोग बढ़ाना होगा। यदि हम सब मिलकर छोटे छोटे कदम उठाएँ, तो आने वाली पीढ़ियों के लिए एक सुंदर और सुरक्षित धरती छोड़ सकते हैं।"
  ),
  hi(
    "hindi-typing-remington-digital-bharat",
    "हिन्दी टाइपिंग टेस्ट – डिजिटल भारत (Remington)",
    "UP Police / Clerk",
    "remington_gail",
    15,
    "डिजिटल भारत अभियान का उद्देश्य देश को एक डिजिटल रूप से सशक्त समाज और ज्ञान आधारित अर्थव्यवस्था में बदलना है। इस अभियान के माध्यम से सरकारी सेवाओं को ऑनलाइन उपलब्ध कराया गया है, ताकि लोगों को दफ्तरों के चक्कर न लगाने पड़ें। आज गाँव का किसान अपने मोबाइल फोन पर फसलों के दाम देख सकता है, विद्यार्थी घर बैठे ऑनलाइन कक्षाओं में पढ़ सकते हैं और बुजुर्गों की पेंशन सीधे उनके बैंक खाते में पहुँच जाती है। डिजिटल भुगतान ने खरीदारी, बिजली के बिल और रेल टिकट का भुगतान बहुत आसान बना दिया है। जन सेवा केंद्र उन लोगों की मदद करते हैं जो कंप्यूटर चलाना नहीं जानते। लेकिन डिजिटल दुनिया के साथ कुछ खतरे भी जुड़े हैं। हमें अपना पासवर्ड किसी को नहीं बताना चाहिए, फर्जी संदेशों और अनजान लिंक से सावधान रहना चाहिए और बैंक से जुड़ी जानकारी गोपनीय रखनी चाहिए। इसलिए तकनीक तक पहुँच के साथ साथ डिजिटल साक्षरता भी उतनी ही जरूरी है। जब हर नागरिक तकनीक का सुरक्षित उपयोग करना सीख जाएगा, तभी इसका पूरा लाभ समाज के अंतिम व्यक्ति तक पहुँच सकेगा।"
  ),
  hi(
    "hindi-typing-inscript-swatantrata-sangram",
    "हिन्दी टाइपिंग टेस्ट – स्वतंत्रता संग्राम (Inscript)",
    "SSC (Hindi Typing)",
    "inscript",
    20,
    "भारत का स्वतंत्रता संग्राम साहस, त्याग और एकता की एक लंबी कहानी है। शुरुआत में दादाभाई नौरोजी और गोपाल कृष्ण गोखले जैसे नेताओं ने अपनी बात शांतिपूर्ण तरीके से अंग्रेज सरकार के सामने रखी। बाद में बाल गंगाधर तिलक ने कहा कि स्वराज हमारा जन्मसिद्ध अधिकार है और हम इसे लेकर रहेंगे। महात्मा गांधी के आने के बाद यह आंदोलन गाँव गाँव तक पहुँच गया। उन्होंने अहिंसा और सत्याग्रह के माध्यम से दिखाया कि आम लोग भी एक शक्तिशाली साम्राज्य का सामना कर सकते हैं। उन्नीस सौ तीस की दांडी यात्रा शांतिपूर्ण विरोध का प्रतीक बन गई। भगत सिंह, चंद्रशेखर आजाद और सुभाष चंद्र बोस जैसे क्रांतिकारियों ने अलग रास्ता चुना, लेकिन उनका सपना भी एक स्वतंत्र भारत ही था। रानी लक्ष्मीबाई और सरोजिनी नायडू जैसी महिलाओं ने भी अद्भुत साहस दिखाया। अंततः पंद्रह अगस्त उन्नीस सौ सैंतालीस को भारत आजाद हुआ। आज की आजादी हमें उन अनगिनत वीरों की याद दिलाती है जिन्होंने देश के लिए अपना जीवन बलिदान कर दिया।"
  ),
  hi(
    "hindi-typing-inscript-shiksha-ka-mahatva",
    "हिन्दी टाइपिंग टेस्ट – शिक्षा का महत्व (Inscript)",
    "Data Entry (Hindi)",
    "inscript",
    15,
    "शिक्षा मनुष्य के जीवन का सबसे मूल्यवान धन है। यह हमें केवल पढ़ना और लिखना ही नहीं सिखाती, बल्कि सोचने, समझने और सही निर्णय लेने की क्षमता भी देती है। एक शिक्षित व्यक्ति अपने अधिकारों और कर्तव्यों को अच्छी तरह जानता है और समाज के विकास में योगदान देता है। शिक्षा से रोजगार के नए अवसर खुलते हैं और गरीबी को दूर करने में मदद मिलती है। विशेष रूप से लड़कियों की शिक्षा पूरे परिवार और आने वाली पीढ़ियों का भविष्य बदल सकती है। सरकार ने हर बच्चे को स्कूल तक पहुँचाने के लिए कई योजनाएँ चलाई हैं, जैसे निःशुल्क शिक्षा, मध्याह्न भोजन और छात्रवृत्ति। फिर भी कई बच्चे गरीबी या जागरूकता की कमी के कारण पढ़ाई बीच में छोड़ देते हैं। इस समस्या को दूर करने के लिए परिवार, शिक्षक और समाज को मिलकर प्रयास करना होगा। अच्छी शिक्षा केवल किताबों तक सीमित नहीं होनी चाहिए, उसमें नैतिक मूल्य, खेल, कला और व्यावहारिक ज्ञान भी शामिल होना चाहिए। जब देश का हर बच्चा शिक्षित होगा, तभी भारत सही अर्थों में एक विकसित और मजबूत राष्ट्र बन सकेगा।"
  ),

  bn(
    "bengali-typing-inscript-samvidhan",
    "বাংলা টাইপিং টেস্ট – ভারতের সংবিধান",
    "WBPSC Clerkship",
    15,
    "ভারতের সংবিধান দেশের সর্বোচ্চ আইন। সংবিধান সভা উনিশশো ঊনপঞ্চাশ সালের ছাব্বিশে নভেম্বর এটি গ্রহণ করে এবং উনিশশো পঞ্চাশ সালের ছাব্বিশে জানুয়ারি থেকে এটি সারা দেশে কার্যকর হয়। ডক্টর ভীমরাও আম্বেদকর খসড়া কমিটির সভাপতি ছিলেন এবং সংবিধান রচনায় তাঁর ভূমিকা ছিল অত্যন্ত গুরুত্বপূর্ণ। সংবিধান ভারতকে একটি সার্বভৌম, সমাজতান্ত্রিক, ধর্মনিরপেক্ষ ও গণতান্ত্রিক প্রজাতন্ত্র হিসেবে ঘোষণা করেছে। এটি প্রত্যেক নাগরিককে সমতা, স্বাধীনতা ও ন্যায়বিচারের অধিকার দেয়। মৌলিক অধিকার আমাদের কথা বলার, মত প্রকাশের এবং দেশের যেকোনো জায়গায় বসবাস করার স্বাধীনতা দেয়। একই সঙ্গে সংবিধান আমাদের মৌলিক কর্তব্যের কথাও মনে করিয়ে দেয়, যেমন জাতীয় পতাকাকে সম্মান করা, সরকারি সম্পত্তি রক্ষা করা এবং পারস্পরিক সম্প্রীতি বজায় রাখা। রাষ্ট্রের নির্দেশমূলক নীতিগুলি সরকারকে জনকল্যাণমূলক আইন তৈরিতে পথ দেখায়। সময়ের সঙ্গে সংবিধানে বহু সংশোধন হয়েছে, তবুও এর মূল কাঠামো আজও অটুট রয়েছে। এই সংবিধানই আমাদের গণতন্ত্রের ভিত্তি এবং প্রতিটি ভারতবাসীর মর্যাদার রক্ষাকবচ। তাই প্রত্যেক নাগরিকের উচিত সংবিধানের আদর্শকে শ্রদ্ধা করা, নিজের অধিকার সম্পর্কে সচেতন থাকা এবং দেশের প্রতি দায়িত্ব পালন করা। বিদ্যালয়ে ছাত্রছাত্রীদের সংবিধানের মূল কথাগুলি সহজ ভাষায় শেখানো হলে তারা ভবিষ্যতে দায়িত্বশীল নাগরিক হয়ে উঠবে।"
  ),
  bn(
    "bengali-typing-inscript-paribesh",
    "বাংলা টাইপিং টেস্ট – পরিবেশ সংরক্ষণ",
    "WBSSC Group C",
    15,
    "পরিবেশ রক্ষা করা আজকের দিনের সবচেয়ে বড় দায়িত্বগুলির একটি। গাছপালা, নদী, পাহাড় ও সমুদ্র আমাদের বিশুদ্ধ বাতাস, পানীয় জল ও খাদ্য জোগায়। কিন্তু দ্রুত শিল্পায়ন, প্লাস্টিকের অতিরিক্ত ব্যবহার এবং নির্বিচারে গাছ কাটার ফলে প্রকৃতির ভারসাম্য নষ্ট হচ্ছে। পৃথিবীর তাপমাত্রা ক্রমশ বাড়ছে, হিমবাহ গলে যাচ্ছে এবং কোথাও খরা আবার কোথাও বন্যার মতো সমস্যা দেখা দিচ্ছে। এর সবচেয়ে বেশি প্রভাব পড়ে কৃষক, জেলে এবং দরিদ্র পরিবারগুলির উপর। পরিবেশ রক্ষা শুধু সরকারের কাজ নয়, এটি প্রত্যেক নাগরিকের কর্তব্য। আমাদের বিদ্যুৎ ও জলের অপচয় বন্ধ করতে হবে, শুকনো ও ভেজা আবর্জনা আলাদা করে ফেলতে হবে এবং প্লাস্টিকের ব্যাগের বদলে কাপড়ের ব্যাগ ব্যবহার করতে হবে। ছাত্রছাত্রীরা নিজেদের বাড়ি ও বিদ্যালয়ের আশেপাশে গাছ লাগাতে পারে। সৌরশক্তি ও বায়ুশক্তির মতো পরিচ্ছন্ন শক্তির ব্যবহার বাড়াতে হবে। আমরা সবাই মিলে যদি ছোট ছোট পদক্ষেপ নিই, তাহলে আগামী প্রজন্মের জন্য একটি সুন্দর ও নিরাপদ পৃথিবী রেখে যেতে পারব। মনে রাখতে হবে, প্রকৃতিকে রক্ষা করলে প্রকৃতিও আমাদের রক্ষা করবে। তাই আজ থেকেই প্রত্যেককে নিজের দায়িত্ব পালন করতে হবে এবং অন্যদেরও সচেতন করে তুলতে হবে।"
  ),
  bn(
    "bengali-typing-inscript-digital-bharat",
    "বাংলা টাইপিং টেস্ট – ডিজিটাল ভারত",
    "Kolkata Police / WBP",
    10,
    "ডিজিটাল ভারত প্রকল্পের লক্ষ্য হল দেশকে একটি ডিজিটালভাবে ক্ষমতায়িত সমাজ এবং জ্ঞানভিত্তিক অর্থনীতিতে রূপান্তরিত করা। এই প্রকল্পের মাধ্যমে বহু সরকারি পরিষেবা অনলাইনে পাওয়া যাচ্ছে, ফলে মানুষকে আর বারবার অফিসে ছুটতে হয় না। আজ গ্রামের একজন কৃষক মোবাইল ফোনে ফসলের দাম দেখতে পারেন, ছাত্রছাত্রীরা বাড়িতে বসে অনলাইন ক্লাস করতে পারে এবং প্রবীণ নাগরিকদের পেনশন সরাসরি তাঁদের ব্যাংক অ্যাকাউন্টে পৌঁছে যায়। ডিজিটাল লেনদেনের ফলে বাজার করা, বিদ্যুতের বিল মেটানো কিংবা ট্রেনের টিকিট কাটা অনেক সহজ হয়েছে। জনপরিষেবা কেন্দ্রগুলি সেইসব মানুষকে সাহায্য করে যাঁরা কম্পিউটার ব্যবহার করতে জানেন না। তবে ডিজিটাল জগতের কিছু বিপদও আছে। নিজের পাসওয়ার্ড কাউকে জানানো উচিত নয়, ভুয়ো বার্তা ও অচেনা লিংক থেকে সাবধান থাকতে হবে এবং ব্যাংক সংক্রান্ত তথ্য গোপন রাখতে হবে। তাই প্রযুক্তির সুযোগের পাশাপাশি ডিজিটাল সাক্ষরতাও সমান জরুরি। প্রত্যেক নাগরিক যখন নিরাপদে প্রযুক্তি ব্যবহার করতে শিখবে, তখনই এর সুফল সমাজের শেষ মানুষটির কাছে পৌঁছাবে। এই লক্ষ্য পূরণে বিদ্যালয়, পঞ্চায়েত এবং স্বেচ্ছাসেবী সংস্থাগুলিকে একসঙ্গে কাজ করতে হবে, যাতে গ্রামের মানুষও নতুন প্রযুক্তির সঙ্গে সহজে পরিচিত হতে পারেন এবং নিজেদের জীবনকে আরও উন্নত করতে পারেন।"
  ),
  bn(
    "bengali-typing-inscript-swadhinata-sangram",
    "বাংলা টাইপিং টেস্ট – স্বাধীনতা সংগ্রাম",
    "WBPSC Clerkship",
    15,
    "ভারতের স্বাধীনতা সংগ্রাম সাহস, আত্মত্যাগ ও ঐক্যের এক দীর্ঘ ইতিহাস। প্রথম দিকে দাদাভাই নওরোজি ও গোপালকৃষ্ণ গোখলের মতো নেতারা শান্তিপূর্ণ উপায়ে ব্রিটিশ সরকারের কাছে দাবি জানাতেন। পরে বাল গঙ্গাধর তিলক ঘোষণা করেন যে স্বরাজ আমাদের জন্মগত অধিকার। মহাত্মা গান্ধীর নেতৃত্বে এই আন্দোলন শহর থেকে গ্রাম পর্যন্ত ছড়িয়ে পড়ে। অহিংসা ও সত্যাগ্রহের মাধ্যমে তিনি দেখিয়েছিলেন যে সাধারণ মানুষও একটি শক্তিশালী সাম্রাজ্যের বিরুদ্ধে রুখে দাঁড়াতে পারে। উনিশশো তিরিশ সালের লবণ সত্যাগ্রহ শান্তিপূর্ণ প্রতিবাদের প্রতীক হয়ে ওঠে। ক্ষুদিরাম বসু, ভগৎ সিং এবং নেতাজি সুভাষচন্দ্র বসুর মতো বিপ্লবীরা ভিন্ন পথ বেছে নিয়েছিলেন, কিন্তু তাঁদের স্বপ্নও ছিল একটি স্বাধীন ভারত। মাতঙ্গিনী হাজরা ও প্রীতিলতা ওয়াদ্দেদারের মতো নারীরাও অসীম সাহসের পরিচয় দিয়েছিলেন। অবশেষে উনিশশো সাতচল্লিশ সালের পনেরোই আগস্ট ভারত স্বাধীন হয়। আজকের স্বাধীনতা আমাদের সেই অগণিত বীরদের কথা মনে করিয়ে দেয়, যাঁরা দেশের জন্য নিজেদের জীবন উৎসর্গ করেছিলেন। তাঁদের ত্যাগ ও আদর্শকে সম্মান জানাতে হলে আমাদের সততা, ঐক্য ও পরিশ্রমের পথে চলতে হবে এবং দেশের গণতন্ত্রকে আরও শক্তিশালী করে তুলতে হবে। তবেই স্বাধীনতার প্রকৃত অর্থ সার্থক হবে।"
  ),
  bn(
    "bengali-typing-inscript-shikshar-gurutwo",
    "বাংলা টাইপিং টেস্ট – শিক্ষার গুরুত্ব",
    "WBSSC Group D / General",
    10,
    "শিক্ষা মানুষের জীবনের সবচেয়ে মূল্যবান সম্পদ। শিক্ষা আমাদের শুধু পড়তে ও লিখতেই শেখায় না, বরং চিন্তা করতে, বুঝতে এবং সঠিক সিদ্ধান্ত নিতেও সাহায্য করে। একজন শিক্ষিত মানুষ নিজের অধিকার ও কর্তব্য সম্পর্কে সচেতন থাকেন এবং সমাজের উন্নয়নে ভূমিকা রাখেন। শিক্ষা কর্মসংস্থানের নতুন সুযোগ তৈরি করে এবং দারিদ্র্য দূর করতে সাহায্য করে। বিশেষ করে মেয়েদের শিক্ষা গোটা পরিবার এবং ভবিষ্যৎ প্রজন্মের জীবন বদলে দিতে পারে। প্রতিটি শিশুকে বিদ্যালয়ে পৌঁছে দেওয়ার জন্য সরকার বিনামূল্যে শিক্ষা, মিড ডে মিল এবং বৃত্তির মতো নানা প্রকল্প চালু করেছে। তবুও অনেক শিশু দারিদ্র্য বা সচেতনতার অভাবে মাঝপথে পড়াশোনা ছেড়ে দেয়। এই সমস্যা দূর করতে পরিবার, শিক্ষক এবং সমাজকে একসঙ্গে কাজ করতে হবে। ভালো শিক্ষা কেবল বইয়ের মধ্যে সীমাবদ্ধ থাকা উচিত নয়, তার মধ্যে নৈতিক মূল্যবোধ, খেলাধুলা, শিল্পকলা এবং ব্যবহারিক জ্ঞানও থাকা দরকার। দেশের প্রতিটি শিশু যখন শিক্ষিত হবে, তখনই ভারত প্রকৃত অর্থে একটি উন্নত ও শক্তিশালী দেশ হয়ে উঠবে। তাই আসুন, আমরা সবাই মিলে শিক্ষার আলো প্রতিটি ঘরে পৌঁছে দেওয়ার শপথ নিই এবং কোনো শিশু যেন বিদ্যালয়ের বাইরে না থাকে, সেদিকে নজর রাখি।"
  ),
];
