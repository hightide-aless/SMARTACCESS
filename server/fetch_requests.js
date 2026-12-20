const axios = require('axios');
const url = 'http://localhost:3000/api/requests?type=comision&limit=10';
axios.get(url, { withCredentials: true }).then(res => {
  console.log('Status:', res.status);
  console.log('Body:', JSON.stringify(res.data, null, 2));
}).catch(err => {
  if (err.response) console.error('Error status:', err.response.status, err.response.data);
  else console.error('Error:', err.message);
});
